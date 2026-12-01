"""
SAM Dataset Loader for PyTorch
Loads raster images (PNG/JPEG/WebP), masks, bounding box prompts, and classification labels.
Includes synchronized data augmentation for training split.
"""

import os
import json
import random
import torch
from torch.utils.data import Dataset
from PIL import Image
import torchvision.transforms as T
import torchvision.transforms.functional as TF
import numpy as np


class SAMFintechDataset(Dataset):
    def __init__(self, manifest_path: str, split: str = "train", img_size: int = 256, augment: bool = True):
        self.img_size = img_size
        self.split = split.lower()
        self.augment = augment and (self.split == "train")
        self.items = []
        self.category_to_idx = {}
        self.idx_to_category = {}

        if not os.path.exists(manifest_path):
            raise FileNotFoundError(f"Manifest file not found at: {manifest_path}")

        with open(manifest_path, "r", encoding="utf-8") as f:
            data = json.load(f)

        for cat in data.get("categories", []):
            idx = int(cat.get("classIndex", len(self.category_to_idx)))
            name = cat.get("name", f"Class-{idx}")
            self.category_to_idx[name] = idx
            self.idx_to_category[idx] = name

        raw_images = data.get("images", [])
        for img_entry in raw_images:
            entry_split = img_entry.get("split", "train").lower()
            if self.split == "all" or entry_split == self.split:
                self.items.append(img_entry)

        self.color_jitter = T.ColorJitter(brightness=0.2, contrast=0.2, saturation=0.15, hue=0.03)
        self.normalize = T.Normalize(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225])

    def __len__(self):
        return len(self.items)

    def __getitem__(self, idx):
        item = self.items[idx]
        file_path = item.get("filePath")

        if not file_path or not os.path.exists(file_path):
            raise FileNotFoundError(f"Dataset image missing on disk: {file_path}")

        image = Image.open(file_path).convert("RGB")
        image = image.resize((self.img_size, self.img_size), Image.Resampling.BILINEAR)

        # Parse normalized Prompt Box [x_min, y_min, x_max, y_max]
        box_coords = self._parse_box(item.get("bbox"))

        # Load pixel mask if available, otherwise align target mask with prompt bounding box
        mask_path = item.get("maskPath")
        if mask_path and os.path.exists(mask_path):
            mask_img = Image.open(mask_path).convert("L").resize((self.img_size, self.img_size), Image.Resampling.NEAREST)
        else:
            mask_img = self._generate_box_mask(box_coords)

        # Synchronized Data Augmentation for training robustness (mobile lighting, angle, flip)
        if self.augment:
            if random.random() < 0.5:
                image = TF.hflip(image)
                mask_img = TF.hflip(mask_img)
                box_coords = [1.0 - box_coords[2], box_coords[1], 1.0 - box_coords[0], box_coords[3]]

            angle = random.uniform(-10.0, 10.0)
            if abs(angle) > 1.0:
                image = TF.rotate(image, angle, interpolation=TF.InterpolationMode.BILINEAR)
                mask_img = TF.rotate(mask_img, angle, interpolation=TF.InterpolationMode.NEAREST)

            image = self.color_jitter(image)

        image_tensor = self.normalize(TF.to_tensor(image))
        mask_arr = (np.array(mask_img) > 127).astype(np.float32)
        mask_tensor = torch.from_numpy(mask_arr).unsqueeze(0)

        # Class Label
        cat_name = item.get("categoryName", "")
        cat_idx = self.category_to_idx.get(cat_name, 0)
        label_tensor = torch.tensor(cat_idx, dtype=torch.long)
        box_tensor = torch.tensor(box_coords, dtype=torch.float32)

        # Optional prompt point (center of bounding box or explicit point)
        point_coords = self._parse_point(item.get("promptPoints"), box_coords)
        point_tensor = torch.tensor(point_coords, dtype=torch.float32)

        return {
            "image": image_tensor,
            "label": label_tensor,
            "mask": mask_tensor,
            "box": box_tensor,
            "point": point_tensor,
            "id": item.get("id"),
            "categoryName": cat_name,
        }

    @staticmethod
    def _parse_box(bbox_raw):
        default_box = [0.12, 0.15, 0.88, 0.85]
        if not bbox_raw:
            return default_box
        try:
            coords = json.loads(bbox_raw) if isinstance(bbox_raw, str) else bbox_raw
            if isinstance(coords, list) and len(coords) == 4:
                vals = [float(v) for v in coords]
                # Normalize if passed in 0..100 percentage scale
                if max(vals) > 1.0:
                    vals = [v / 100.0 for v in vals]
                x1 = max(0.0, min(0.95, vals[0]))
                y1 = max(0.0, min(0.95, vals[1]))
                x2 = max(x1 + 0.05, min(1.0, vals[2]))
                y2 = max(y1 + 0.05, min(1.0, vals[3]))
                return [x1, y1, x2, y2]
        except Exception:
            pass
        return default_box

    @staticmethod
    def _parse_point(points_raw, box_coords):
        cx = (box_coords[0] + box_coords[2]) / 2.0
        cy = (box_coords[1] + box_coords[3]) / 2.0
        if not points_raw:
            return [cx, cy]
        try:
            pts = json.loads(points_raw) if isinstance(points_raw, str) else points_raw
            if isinstance(pts, list) and len(pts) > 0:
                first = pts[0]
                if isinstance(first, dict) and "x" in first and "y" in first:
                    px, py = float(first["x"]), float(first["y"])
                    if max(px, py) > 1.0:
                        px, py = px / 100.0, py / 100.0
                    return [max(0.0, min(1.0, px)), max(0.0, min(1.0, py))]
        except Exception:
            pass
        return [cx, cy]

    def _generate_box_mask(self, box_coords):
        mask = np.zeros((self.img_size, self.img_size), dtype=np.uint8)
        x1 = int(box_coords[0] * self.img_size)
        y1 = int(box_coords[1] * self.img_size)
        x2 = int(box_coords[2] * self.img_size)
        y2 = int(box_coords[3] * self.img_size)
        mask[y1:y2, x1:x2] = 255
        return Image.fromarray(mask, mode="L")
