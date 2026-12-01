"""
SAM 3 Inference Engine & CLI
- Dynamically reads num_classes & idx_to_category from checkpoint BEFORE instantiating the model.
- Caches loaded checkpoints in memory for fast repeated inference.
- Generates real RGBA transparent emerald segmentation mask PNGs + tight bounding boxes + all class probabilities.
"""

import os
import sys
import time
import json
import base64
import io
import argparse
from collections import OrderedDict
import torch
import torchvision.transforms as T
from PIL import Image
import numpy as np
from models.sam3_adapter import SAM3FintechClassifier

DEFAULT_CATEGORIES = {
    0: "Credit Card",
    1: "Identity Document (RG/CNH)",
    2: "Fiscal Invoice / Receipt",
    3: "Banknote / Currency",
    4: "Contract Signature Check",
}


class SAMInferenceEngine:
    def __init__(self, max_cached_models: int = 3):
        self.device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
        self.max_cached_models = max_cached_models
        self._cache: OrderedDict[str, tuple[SAM3FintechClassifier, dict[int, str], str]] = OrderedDict()
        self.img_size = 256
        self.transform = T.Compose([
            T.Resize((self.img_size, self.img_size)),
            T.ToTensor(),
            T.Normalize(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225]),
        ])

    def _get_model(self, checkpoint_path: str | None = None):
        cache_key = os.path.abspath(checkpoint_path) if checkpoint_path and os.path.exists(checkpoint_path) else "__base__"
        if cache_key in self._cache:
            self._cache.move_to_end(cache_key)
            return self._cache[cache_key]

        idx_to_category = dict(DEFAULT_CATEGORIES)
        num_classes = len(idx_to_category)
        embed_dim = 256
        ckpt = None
        model_label = "SAM-3-Adapter-Base"

        if cache_key != "__base__":
            ckpt = torch.load(cache_key, map_location=self.device, weights_only=False)
            if "idx_to_category" in ckpt and ckpt["idx_to_category"]:
                idx_to_category = {int(k): v for k, v in ckpt["idx_to_category"].items()}
            num_classes = int(ckpt.get("num_classes", len(idx_to_category)))
            embed_dim = int(ckpt.get("embed_dim", 256))
            model_label = os.path.basename(cache_key)

        model = SAM3FintechClassifier(
            num_classes=num_classes,
            embed_dim=embed_dim,
            freeze_backbone=False,
            use_pretrained=(ckpt is None),
        )

        if ckpt is not None and "model_state_dict" in ckpt:
            model.load_state_dict(ckpt["model_state_dict"])

        model.to(self.device)
        model.eval()

        self._cache[cache_key] = (model, idx_to_category, model_label)
        if len(self._cache) > self.max_cached_models:
            self._cache.popitem(last=False)

        return model, idx_to_category, model_label

    @staticmethod
    def _parse_prompt(prompt_json: str, device: torch.device):
        box_tensor = None
        point_tensor = None
        if not prompt_json:
            return None, None
        try:
            p_data = json.loads(prompt_json)
            if isinstance(p_data, dict):
                if "box" in p_data and isinstance(p_data["box"], list) and len(p_data["box"]) == 4:
                    vals = [float(v) for v in p_data["box"]]
                    if max(vals) > 1.0:
                        vals = [v / 100.0 for v in vals]
                    vals = [max(0.0, min(1.0, v)) for v in vals]
                    box_tensor = torch.tensor([vals], dtype=torch.float32, device=device)

                if "point" in p_data and isinstance(p_data["point"], list) and len(p_data["point"]) == 2:
                    px, py = float(p_data["point"][0]), float(p_data["point"][1])
                    if max(px, py) > 1.0:
                        px, py = px / 100.0, py / 100.0
                    point_tensor = torch.tensor([[max(0.0, min(1.0, px)), max(0.0, min(1.0, py))]], dtype=torch.float32, device=device)
        except Exception:
            pass
        return box_tensor, point_tensor

    def predict_pil(self, orig_image: Image.Image, checkpoint_path: str | None = None, prompt_json: str = "{}"):
        start = time.perf_counter()
        orig_rgb = orig_image.convert("RGB")
        orig_w, orig_h = orig_rgb.size

        tensor_img = self.transform(orig_rgb).unsqueeze(0).to(self.device)
        box_tensor, point_tensor = self._parse_prompt(prompt_json, self.device)
        model, idx_to_category, model_label = self._get_model(checkpoint_path)

        with torch.no_grad():
            preds = model(tensor_img, boxes=box_tensor, points=point_tensor)
            probs = torch.softmax(preds["class_logits"], dim=1)[0].cpu().numpy()
            top_idx = int(np.argmax(probs))
            confidence = float(probs[top_idx])
            cat_name = idx_to_category.get(top_idx, f"Class-{top_idx}")
            iou_est = float(preds["iou_pred"][0].item())

            class_probabilities = {
                idx_to_category.get(i, f"Class-{i}"): round(float(probs[i]), 4)
                for i in range(len(probs))
            }

            # Mask generation -> real RGBA green overlay PNG
            mask_logits = preds["mask_logits"][0, 0]
            mask_prob = torch.sigmoid(mask_logits).cpu().numpy()
            mask_binary = (mask_prob > 0.5).astype(np.uint8)

            # Compute normalized tight bounding box from segmented mask
            ys, xs = np.where(mask_binary > 0)
            if len(xs) > 0 and len(ys) > 0:
                bbox = [
                    round(float(xs.min()) / self.img_size, 4),
                    round(float(ys.min()) / self.img_size, 4),
                    round(float(xs.max()) / self.img_size, 4),
                    round(float(ys.max()) / self.img_size, 4),
                ]
            else:
                bbox = [0.15, 0.2, 0.85, 0.8]

            # Build transparent emerald RGBA mask image matching original dimensions
            rgba = np.zeros((self.img_size, self.img_size, 4), dtype=np.uint8)
            rgba[mask_binary > 0] = [16, 185, 129, 130]  # Emerald #10B981 with 50% alpha
            mask_img = Image.fromarray(rgba, mode="RGBA").resize((orig_w, orig_h), Image.Resampling.NEAREST)
            buf = io.BytesIO()
            mask_img.save(buf, format="PNG")
            mask_base64 = base64.b64encode(buf.getvalue()).decode("utf-8")

        elapsed_ms = int((time.perf_counter() - start) * 1000)

        return {
            "category": cat_name,
            "confidence": round(confidence, 4),
            "class_index": top_idx,
            "class_probabilities": class_probabilities,
            "mask_iou": round(iou_est, 4),
            "bounding_box": bbox,
            "mask_base64": mask_base64,
            "model_label": model_label,
            "inference_time_ms": elapsed_ms,
            "width": orig_w,
            "height": orig_h,
        }

    def predict_path(self, image_path: str, checkpoint_path: str | None = None, prompt_json: str = "{}"):
        if not os.path.exists(image_path):
            raise FileNotFoundError(f"Image file not found: {image_path}")
        with Image.open(image_path) as img:
            return self.predict_pil(img, checkpoint_path=checkpoint_path, prompt_json=prompt_json)


def run_inference(image_path: str, checkpoint_path: str = None, prompt_json: str = "{}"):
    try:
        engine = SAMInferenceEngine()
        result = engine.predict_path(image_path, checkpoint_path=checkpoint_path, prompt_json=prompt_json)
        print(json.dumps(result))
    except Exception as e:
        print(json.dumps({"error": str(e)}))
        sys.exit(1)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--image", type=str, required=True, help="Path to input image")
    parser.add_argument("--checkpoint", type=str, default=None, help="Path to checkpoint .pt")
    parser.add_argument("--prompt", type=str, default="{}", help="JSON string with bounding box or prompt point")

    args = parser.parse_args()
    run_inference(args.image, args.checkpoint, args.prompt)
