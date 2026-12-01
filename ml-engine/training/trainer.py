"""
PyTorch Fine-Tuning Loop for SAM 3
Coordinates epoch iterations, metric calculation, checkpoint serialization,
and authenticated HTTP webhook reporting back to the ASP.NET Core API.
"""

import os
import sys
import requests
import torch
from torch.utils.data import DataLoader
from models.sam3_adapter import SAM3FintechClassifier, CombinedSAMLoss
from dataset.sam_dataset import SAMFintechDataset


class SAMTrainer:
    def __init__(
        self,
        job_id: str,
        manifest_path: str,
        api_url: str = "http://localhost:5000",
        worker_api_key: str = None,
        epochs: int = 10,
        batch_size: int = 4,
        learning_rate: float = 0.0001,
        freeze_backbone: bool = True,
        checkpoint_dir: str = None,
        use_pretrained: bool = True,
        device: str = None,
    ):
        self.job_id = job_id
        self.manifest_path = manifest_path
        self.api_url = api_url.rstrip("/") if api_url else ""
        self.worker_api_key = worker_api_key or os.environ.get("WORKER_API_KEY", "sam3-internal-worker-key-dev")
        self.epochs = max(1, int(epochs))
        self.batch_size = max(1, int(batch_size))
        self.learning_rate = float(learning_rate)
        self.freeze_backbone = bool(freeze_backbone)
        self.use_pretrained = bool(use_pretrained)

        if checkpoint_dir:
            self.checkpoint_dir = checkpoint_dir
        else:
            repo_storage = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "storage", "checkpoints"))
            self.checkpoint_dir = os.environ.get("CHECKPOINT_DIR", repo_storage)

        os.makedirs(self.checkpoint_dir, exist_ok=True)

        if device is None:
            self.device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
        else:
            self.device = torch.device(device)

        print(f"[SAM-Trainer] Initialized Job={job_id} | Device={self.device} | Epochs={self.epochs} | BS={self.batch_size} | LR={self.learning_rate}")

    def _headers(self):
        return {"X-Worker-Api-Key": self.worker_api_key}

    def notify_api_progress(self, epoch: int, step: int, train_loss: float, val_loss: float, acc: float, miou: float, msg: str):
        if not self.api_url:
            return
        try:
            payload = {
                "epoch": epoch,
                "step": step,
                "trainLoss": round(float(train_loss), 4),
                "valLoss": round(float(val_loss), 4) if val_loss is not None else None,
                "accuracy": round(float(acc), 4) if acc is not None else None,
                "meanIoU": round(float(miou), 4) if miou is not None else None,
                "logMessage": msg,
            }
            url = f"{self.api_url}/api/training/jobs/{self.job_id}/progress"
            requests.post(url, json=payload, headers=self._headers(), timeout=10)
        except Exception as e:
            print(f"[SAM-Trainer] Progress webhook warning: {e}", file=sys.stderr)

    def notify_api_complete(self, checkpoint_path: str, best_acc: float, best_miou: float):
        if not self.api_url:
            return
        try:
            payload = {
                "checkpointPath": checkpoint_path,
                "bestAccuracy": round(float(best_acc), 4) if best_acc is not None else None,
                "bestMeanIoU": round(float(best_miou), 4) if best_miou is not None else None,
            }
            url = f"{self.api_url}/api/training/jobs/{self.job_id}/complete"
            requests.post(url, json=payload, headers=self._headers(), timeout=10)
        except Exception as e:
            print(f"[SAM-Trainer] Completion webhook warning: {e}", file=sys.stderr)

    def notify_api_fail(self, error_message: str):
        if not self.api_url:
            return
        try:
            payload = {"errorMessage": error_message}
            url = f"{self.api_url}/api/training/jobs/{self.job_id}/fail"
            requests.post(url, json=payload, headers=self._headers(), timeout=10)
        except Exception as e:
            print(f"[SAM-Trainer] Failure webhook warning: {e}", file=sys.stderr)

    @staticmethod
    def compute_iou(pred_masks, target_masks, threshold: float = 0.5):
        preds = (torch.sigmoid(pred_masks) > threshold).float()
        intersection = (preds * target_masks).sum(dim=(2, 3))
        union = preds.sum(dim=(2, 3)) + target_masks.sum(dim=(2, 3)) - intersection
        iou = (intersection + 1e-6) / (union + 1e-6)
        return iou.mean().item()

    def run(self):
        try:
            # 1. Datasets & Dataloaders
            train_dataset = SAMFintechDataset(self.manifest_path, split="train", augment=True)
            val_dataset = SAMFintechDataset(self.manifest_path, split="validation", augment=False)

            if len(train_dataset) == 0:
                train_dataset = SAMFintechDataset(self.manifest_path, split="all", augment=True)

            if len(train_dataset) == 0:
                raise ValueError("Training dataset has 0 samples.")

            if len(val_dataset) == 0:
                val_dataset = SAMFintechDataset(self.manifest_path, split="all", augment=False)

            num_classes = max(len(train_dataset.category_to_idx), 2)
            train_loader = DataLoader(train_dataset, batch_size=min(self.batch_size, len(train_dataset)), shuffle=True)
            val_loader = DataLoader(val_dataset, batch_size=min(self.batch_size, len(val_dataset)), shuffle=False)

            # 2. Model, Loss & Optimizer
            model = SAM3FintechClassifier(
                num_classes=num_classes,
                embed_dim=256,
                freeze_backbone=self.freeze_backbone,
                use_pretrained=self.use_pretrained,
            ).to(self.device)

            criterion = CombinedSAMLoss(cls_weight=1.0, seg_weight=1.0, iou_weight=0.25)
            trainable_params = [p for p in model.parameters() if p.requires_grad]
            optimizer = torch.optim.AdamW(trainable_params, lr=self.learning_rate, weight_decay=1e-4)
            scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=self.epochs, eta_min=1e-6)

            best_acc = -1.0
            best_miou = 0.0
            best_checkpoint_rel = ""
            best_checkpoint_full = ""

            print(f"[SAM-Trainer] Starting fine-tuning: {self.epochs} epochs, {len(train_dataset)} train / {len(val_dataset)} val, {num_classes} classes")

            for epoch in range(1, self.epochs + 1):
                model.train()
                epoch_loss = 0.0
                step = 0

                for batch in train_loader:
                    step += 1
                    images = batch["image"].to(self.device)
                    labels = batch["label"].to(self.device)
                    masks = batch["mask"].to(self.device)
                    boxes = batch["box"].to(self.device)
                    points = batch["point"].to(self.device)

                    optimizer.zero_grad()
                    preds = model(images, boxes=boxes, points=points)
                    loss, _, _ = criterion(preds, labels, masks)
                    loss.backward()
                    torch.nn.utils.clip_grad_norm_(trainable_params, max_norm=2.0)
                    optimizer.step()

                    epoch_loss += loss.item()

                scheduler.step()
                avg_train_loss = epoch_loss / max(step, 1)

                # Validation Loop
                model.eval()
                val_loss = 0.0
                correct = 0
                total = 0
                total_miou = 0.0
                val_steps = 0

                with torch.no_grad():
                    for batch in val_loader:
                        val_steps += 1
                        images = batch["image"].to(self.device)
                        labels = batch["label"].to(self.device)
                        masks = batch["mask"].to(self.device)
                        boxes = batch["box"].to(self.device)
                        points = batch["point"].to(self.device)

                        preds = model(images, boxes=boxes, points=points)
                        loss, _, _ = criterion(preds, labels, masks)
                        val_loss += loss.item()

                        pred_cls = preds["class_logits"].argmax(dim=1)
                        correct += (pred_cls == labels).sum().item()
                        total += labels.size(0)
                        total_miou += self.compute_iou(preds["mask_logits"], masks)

                avg_val_loss = val_loss / max(val_steps, 1)
                accuracy = (correct / total) if total > 0 else 0.0
                avg_miou = total_miou / max(val_steps, 1)

                msg = f"Val Loss: {avg_val_loss:.4f} | Accuracy: {accuracy * 100:.2f}% | SAM mIoU: {avg_miou:.4f}"
                print(f"[SAM-Trainer] Epoch {epoch}/{self.epochs} - Train Loss: {avg_train_loss:.4f} | {msg}")

                if accuracy >= best_acc or epoch == self.epochs:
                    best_acc = max(accuracy, best_acc)
                    best_miou = max(avg_miou, best_miou)
                    ckpt_filename = f"sam3_fintech_{self.job_id[:8]}_best.pt"
                    full_ckpt_path = os.path.join(self.checkpoint_dir, ckpt_filename)
                    torch.save(
                        {
                            "epoch": epoch,
                            "model_state_dict": model.state_dict(),
                            "num_classes": num_classes,
                            "embed_dim": model.embed_dim,
                            "backbone_name": model.backbone_name,
                            "category_to_idx": train_dataset.category_to_idx,
                            "idx_to_category": {int(k): v for k, v in train_dataset.idx_to_category.items()},
                            "accuracy": accuracy,
                            "mean_iou": avg_miou,
                        },
                        full_ckpt_path,
                    )
                    best_checkpoint_rel = f"checkpoints/{ckpt_filename}"
                    best_checkpoint_full = full_ckpt_path

                self.notify_api_progress(
                    epoch=epoch,
                    step=step,
                    train_loss=avg_train_loss,
                    val_loss=avg_val_loss,
                    acc=accuracy,
                    miou=avg_miou,
                    msg=msg,
                )

            self.notify_api_complete(best_checkpoint_rel, max(best_acc, 0.0), best_miou)
            print(f"[SAM-Trainer] Training finished! Checkpoint: {best_checkpoint_full}")
            return {
                "checkpoint_relative_path": best_checkpoint_rel,
                "checkpoint_full_path": best_checkpoint_full,
                "best_accuracy": max(best_acc, 0.0),
                "best_mean_iou": best_miou,
            }

        except Exception as e:
            err = f"Training failed with exception: {str(e)}"
            print(f"[SAM-Trainer] {err}", file=sys.stderr)
            self.notify_api_fail(err)
            raise
