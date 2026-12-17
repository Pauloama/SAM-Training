import base64
import io
import json
import os
import sys
import tempfile
import unittest
import torch
from PIL import Image, ImageDraw
from fastapi.testclient import TestClient

# Add ml-engine root to import path
ML_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if ML_ROOT not in sys.path:
    sys.path.insert(0, ML_ROOT)

from models.sam3_adapter import SAM3FintechClassifier, CombinedSAMLoss
from dataset.sam_dataset import SAMFintechDataset
from training.trainer import SAMTrainer
from inference import SAMInferenceEngine
from server import app, WORKER_API_KEY


def _make_test_png_bytes(color=(138, 5, 190), size=(160, 120)) -> bytes:
    img = Image.new("RGB", size, color=(15, 23, 42))
    draw = ImageDraw.Draw(img)
    draw.rectangle([20, 20, size[0] - 20, size[1] - 20], fill=color, outline=(16, 185, 129), width=3)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


class TestSAM3MLEngine(unittest.TestCase):
    def test_sam3_adapter_batch_size_one_and_prompt_fusion(self):
        """Verifies LayerNorm works at batch_size=1 in train mode AND prompts genuinely influence outputs."""
        torch.manual_seed(42)
        model = SAM3FintechClassifier(num_classes=5, embed_dim=64, freeze_backbone=False, use_pretrained=False)
        model.train()

        x = torch.randn(1, 3, 128, 128)
        box_a = torch.tensor([[0.1, 0.1, 0.4, 0.4]])
        box_b = torch.tensor([[0.6, 0.6, 0.95, 0.95]])
        point_a = torch.tensor([[0.25, 0.25]])
        point_b = torch.tensor([[0.8, 0.8]])

        out_a = model(x, boxes=box_a, points=point_a)
        self.assertEqual(out_a["mask_logits"].shape, (1, 1, 128, 128))
        self.assertEqual(out_a["class_logits"].shape, (1, 5))
        self.assertEqual(out_a["iou_pred"].shape, (1,))

        # Verify loss backprop works cleanly with batch_size=1
        criterion = CombinedSAMLoss()
        target_cls = torch.tensor([2], dtype=torch.long)
        target_mask = torch.ones(1, 1, 128, 128)
        loss, _, _ = criterion(out_a, target_cls, target_mask)
        loss.backward()

        # Verify prompt fusion actually alters predictions in eval mode
        model.eval()
        with torch.no_grad():
            eval_a = model(x, boxes=box_a, points=point_a)
            eval_b = model(x, boxes=box_b, points=point_b)
        diff = (eval_a["mask_logits"] - eval_b["mask_logits"]).abs().max().item()
        self.assertGreater(diff, 1e-6, "Prompt embeddings must actively influence mask decoder output.")

    def test_train_6_classes_and_load_checkpoint_dynamically(self):
        """Verifies end-to-end training with 6 custom classes and dynamic checkpoint loading without shape mismatch."""
        with tempfile.TemporaryDirectory() as tmp:
            img_paths = []
            colors = [(138, 5, 190), (6, 95, 70), (71, 85, 105), (3, 105, 161), (157, 23, 77), (217, 119, 6)]
            cat_names = [f"Category-{i}" for i in range(6)]

            for i, color in enumerate(colors):
                p = os.path.join(tmp, f"sample_{i}.png")
                with open(p, "wb") as f:
                    f.write(_make_test_png_bytes(color=color))
                img_paths.append(p)

            manifest = {
                "categories": [{"classIndex": i, "id": f"c-{i}", "name": cat_names[i]} for i in range(6)],
                "images": [
                    {
                        "id": f"img-{i}",
                        "filePath": img_paths[i],
                        "categoryName": cat_names[i],
                        "split": "train" if i < 4 else "validation",
                        "bbox": "[0.15, 0.15, 0.85, 0.85]",
                    }
                    for i in range(6)
                ],
            }
            manifest_path = os.path.join(tmp, "manifest.json")
            with open(manifest_path, "w", encoding="utf-8") as f:
                json.dump(manifest, f)

            ckpt_dir = os.path.join(tmp, "checkpoints")
            trainer = SAMTrainer(
                job_id="12345678-test-job",
                manifest_path=manifest_path,
                api_url="",
                epochs=2,
                batch_size=2,
                learning_rate=0.001,
                freeze_backbone=False,
                checkpoint_dir=ckpt_dir,
                use_pretrained=False,
            )
            summary = trainer.run()
            ckpt_full = summary["checkpoint_full_path"]
            self.assertTrue(os.path.exists(ckpt_full))

            # Load 6-class checkpoint dynamically into SAMInferenceEngine
            engine = SAMInferenceEngine()
            result = engine.predict_path(img_paths[5], checkpoint_path=ckpt_full, prompt_json='{"box":[0.1,0.1,0.9,0.9]}')
            self.assertIn(result["category"], cat_names)
            self.assertEqual(len(result["class_probabilities"]), 6)
            self.assertGreaterEqual(result["mask_iou"], 0.0)
            self.assertLessEqual(result["mask_iou"], 1.0)
            # Verify real PNG mask returned
            mask_bytes = base64.b64decode(result["mask_base64"])
            mask_img = Image.open(io.BytesIO(mask_bytes))
            self.assertEqual(mask_img.size, (160, 120))
            self.assertEqual(mask_img.mode, "RGBA")

    def test_fastapi_server_auth_and_predict(self):
        client = TestClient(app)

        # Health endpoint is public
        health = client.get("/health")
        self.assertEqual(health.status_code, 200)
        self.assertEqual(health.json()["status"], "healthy")

        # Predict requires X-Worker-Api-Key
        png_bytes = _make_test_png_bytes()
        unauth = client.post("/predict", files={"file": ("card.png", png_bytes, "image/png")})
        self.assertEqual(unauth.status_code, 401)

        # Authenticated predict returns valid classification + real mask
        auth_resp = client.post(
            "/predict",
            headers={"X-Worker-Api-Key": WORKER_API_KEY},
            files={"file": ("card.png", png_bytes, "image/png")},
            data={"prompt_json": '{"point":[0.5,0.5]}'},
        )
        self.assertEqual(auth_resp.status_code, 200)
        body = auth_resp.json()
        self.assertIn("category", body)
        self.assertIn("mask_base64", body)
        self.assertIn("class_probabilities", body)
        self.assertGreater(len(body["class_probabilities"]), 0)


if __name__ == "__main__":
    unittest.main()
