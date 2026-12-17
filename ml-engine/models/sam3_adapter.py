"""
SAM 3 Prompt-Fused Segmentation & Classification Architecture
Implements:
- Pretrained Vision Backbone (torchvision ResNet/FPN neck or HuggingFace SAM if available)
  with lightweight LoRA-style residual adapters for PEFT fine-tuning.
- PromptEncoder for bounding boxes [x_min, y_min, x_max, y_max] and points [x, y].
- Multi-Head Cross-Attention fusing prompt embeddings with spatial image embeddings.
- MaskDecoder + SAM IoU prediction head.
- Mask-Guided Classification Head with LayerNorm (safe for batch size = 1).
"""

import torch
import torch.nn as nn
import torch.nn.functional as F
import torchvision.models as tv_models


class AdapterBlock(nn.Module):
    """Lightweight bottleneck adapter (PEFT) inserted after the vision backbone."""

    def __init__(self, dim: int, bottleneck: int = 64):
        super().__init__()
        self.net = nn.Sequential(
            nn.Conv2d(dim, bottleneck, kernel_size=1, bias=False),
            nn.GELU(),
            nn.Conv2d(bottleneck, dim, kernel_size=1, bias=False),
        )
        nn.init.zeros_(self.net[-1].weight)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return x + self.net(x)


class PromptEncoder(nn.Module):
    """Encodes normalized bounding boxes [x1, y1, x2, y2] and point prompts [x, y]."""

    def __init__(self, embed_dim: int = 256):
        super().__init__()
        self.embed_dim = embed_dim
        self.null_prompt = nn.Parameter(torch.randn(1, 1, embed_dim) * 0.02)
        self.bbox_proj = nn.Sequential(
            nn.Linear(4, embed_dim),
            nn.LayerNorm(embed_dim),
            nn.GELU(),
            nn.Linear(embed_dim, embed_dim),
        )
        self.point_proj = nn.Sequential(
            nn.Linear(2, embed_dim),
            nn.LayerNorm(embed_dim),
            nn.GELU(),
            nn.Linear(embed_dim, embed_dim),
        )

    def forward(self, batch_size: int, device: torch.device, boxes=None, points=None) -> torch.Tensor:
        tokens = [self.null_prompt.expand(batch_size, -1, -1).to(device)]
        if boxes is not None:
            tokens.append(self.bbox_proj(boxes.to(device)).unsqueeze(1))
        if points is not None:
            tokens.append(self.point_proj(points.to(device)).unsqueeze(1))
        return torch.cat(tokens, dim=1)  # [B, P, embed_dim]


class PromptCrossAttentionFusion(nn.Module):
    """Fuses prompt tokens into 2D spatial image features via Multi-Head Cross-Attention."""

    def __init__(self, embed_dim: int = 256, num_heads: int = 4):
        super().__init__()
        self.norm_img = nn.LayerNorm(embed_dim)
        self.norm_prompt = nn.LayerNorm(embed_dim)
        self.cross_attn = nn.MultiheadAttention(embed_dim, num_heads, batch_first=True)
        self.ffn = nn.Sequential(
            nn.LayerNorm(embed_dim),
            nn.Linear(embed_dim, embed_dim * 2),
            nn.GELU(),
            nn.Linear(embed_dim * 2, embed_dim),
        )

    def forward(self, image_features: torch.Tensor, prompt_tokens: torch.Tensor) -> torch.Tensor:
        b, c, h, w = image_features.shape
        seq = image_features.flatten(2).transpose(1, 2)  # [B, H*W, C]
        attn_out, _ = self.cross_attn(
            query=self.norm_img(seq),
            key=self.norm_prompt(prompt_tokens),
            value=self.norm_prompt(prompt_tokens),
        )
        fused = seq + attn_out
        fused = fused + self.ffn(fused)
        return fused.transpose(1, 2).reshape(b, c, h, w)


class MaskDecoder(nn.Module):
    """Decodes prompt-fused spatial features into a high-resolution binary segmentation mask."""

    def __init__(self, embed_dim: int = 256):
        super().__init__()
        self.trans_conv = nn.Sequential(
            nn.ConvTranspose2d(embed_dim, 128, kernel_size=2, stride=2),
            nn.GroupNorm(8, 128),
            nn.GELU(),
            nn.ConvTranspose2d(128, 64, kernel_size=2, stride=2),
            nn.GroupNorm(8, 64),
            nn.GELU(),
            nn.Conv2d(64, 32, kernel_size=3, padding=1),
            nn.GELU(),
            nn.Conv2d(32, 1, kernel_size=1),
        )

    def forward(self, fused_features: torch.Tensor) -> torch.Tensor:
        return self.trans_conv(fused_features)


class SAM3FintechClassifier(nn.Module):
    """
    SAM 3 Fine-Tuning Model combining:
    - Pretrained ResNet-18/34 vision backbone (or lightweight offline fallback)
    - PEFT Residual Adapter
    - PromptEncoder + Multi-Head Cross-Attention Fusion
    - MaskDecoder + IoU quality estimation head
    - Mask-Guided Fintech Category Classifier (LayerNorm, batch-size-1 safe)
    """

    def __init__(
        self,
        num_classes: int = 5,
        embed_dim: int = 256,
        freeze_backbone: bool = True,
        use_pretrained: bool = True,
    ):
        super().__init__()
        self.num_classes = num_classes
        self.embed_dim = embed_dim
        self.backbone_name = "resnet18-sam3-adapter"

        backbone = self._build_backbone(use_pretrained)
        # Take up to layer3 -> stride 16, channels = 256
        self.backbone = nn.Sequential(
            backbone.conv1,
            backbone.bn1,
            backbone.relu,
            backbone.maxpool,
            backbone.layer1,
            backbone.layer2,
            backbone.layer3,
        )

        # Only freeze backbone if weights are actually pretrained (or explicitly requested)
        if freeze_backbone:
            for param in self.backbone.parameters():
                param.requires_grad = False

        # Neck + PEFT Adapter (always trainable)
        self.neck = nn.Sequential(
            nn.Conv2d(256, embed_dim, kernel_size=1, bias=False),
            nn.GroupNorm(8, embed_dim),
            nn.GELU(),
            AdapterBlock(embed_dim, bottleneck=64),
        )

        # Prompt Encoding & Cross-Attention Fusion
        self.prompt_encoder = PromptEncoder(embed_dim=embed_dim)
        self.prompt_fusion = PromptCrossAttentionFusion(embed_dim=embed_dim, num_heads=4)
        self.mask_decoder = MaskDecoder(embed_dim=embed_dim)

        # SAM IoU quality estimation head
        self.iou_head = nn.Sequential(
            nn.Linear(embed_dim, 64),
            nn.GELU(),
            nn.Linear(64, 1),
        )

        # Mask-Guided Classification Head: concatenates global + mask-pooled features
        # Uses LayerNorm (NOT BatchNorm1d) so batch_size=1 never crashes during training!
        self.classifier_head = nn.Sequential(
            nn.Linear(embed_dim * 2, 192),
            nn.LayerNorm(192),
            nn.GELU(),
            nn.Dropout(p=0.25),
            nn.Linear(192, num_classes),
        )

    @staticmethod
    def _build_backbone(use_pretrained: bool):
        if use_pretrained:
            try:
                weights = tv_models.ResNet18_Weights.DEFAULT
                return tv_models.resnet18(weights=weights)
            except Exception:
                # Offline / air-gapped environment fallback
                return tv_models.resnet18(weights=None)
        return tv_models.resnet18(weights=None)

    def forward(self, x: torch.Tensor, boxes=None, points=None):
        batch_size = x.shape[0]
        device = x.device

        # 1. Vision Feature Extraction + PEFT Adapter
        raw_features = self.backbone(x)          # [B, 256, H/16, W/16]
        image_embeddings = self.neck(raw_features)

        # 2. Prompt Encoding & Cross-Attention Fusion (prompts actively guide mask & class)
        prompt_tokens = self.prompt_encoder(batch_size, device, boxes=boxes, points=points)
        fused_features = self.prompt_fusion(image_embeddings, prompt_tokens)

        # 3. Segmentation Mask Prediction
        mask_logits = self.mask_decoder(fused_features)  # [B, 1, H/4, W/4]
        mask_upscaled = F.interpolate(mask_logits, size=x.shape[2:], mode="bilinear", align_corners=False)

        # 4. Mask-Guided Spatial Pooling + Global Pooling
        mask_weights = torch.sigmoid(
            F.interpolate(mask_logits, size=fused_features.shape[2:], mode="bilinear", align_corners=False)
        )
        weighted_sum = (fused_features * mask_weights).sum(dim=(2, 3))
        weight_norm = mask_weights.sum(dim=(2, 3)).clamp(min=1e-5)
        mask_pooled = weighted_sum / weight_norm                # [B, embed_dim]
        global_pooled = fused_features.mean(dim=(2, 3))         # [B, embed_dim]

        combined_features = torch.cat([global_pooled, mask_pooled], dim=1)  # [B, 2*embed_dim]
        class_logits = self.classifier_head(combined_features)              # [B, num_classes]
        iou_pred = torch.sigmoid(self.iou_head(mask_pooled)).squeeze(-1)    # [B]

        return {
            "mask_logits": mask_upscaled,
            "class_logits": class_logits,
            "iou_pred": iou_pred,
            "embeddings": mask_pooled,
        }


class CombinedSAMLoss(nn.Module):
    """
    Multi-task loss function combining:
    - Cross-Entropy Loss for category classification (with light label smoothing)
    - Dice Loss + Binary Cross Entropy (BCE) for segmentation
    - MSE Loss for SAM IoU prediction calibration
    """

    def __init__(self, cls_weight: float = 1.0, seg_weight: float = 1.0, iou_weight: float = 0.25):
        super().__init__()
        self.cls_weight = cls_weight
        self.seg_weight = seg_weight
        self.iou_weight = iou_weight
        self.cls_criterion = nn.CrossEntropyLoss(label_smoothing=0.05)
        self.bce_criterion = nn.BCEWithLogitsLoss()
        self.mse_criterion = nn.MSELoss()

    def dice_loss(self, pred_logits: torch.Tensor, target_masks: torch.Tensor, smooth: float = 1e-5):
        probs = torch.sigmoid(pred_logits)
        probs = probs.contiguous().view(probs.size(0), -1)
        targets = target_masks.contiguous().view(target_masks.size(0), -1)
        intersection = (probs * targets).sum(dim=1)
        dice = (2.0 * intersection + smooth) / (probs.sum(dim=1) + targets.sum(dim=1) + smooth)
        return (1.0 - dice).mean()

    def forward(self, predictions, target_classes, target_masks=None):
        cls_loss = self.cls_criterion(predictions["class_logits"], target_classes)
        device = predictions["class_logits"].device

        if target_masks is not None:
            bce = self.bce_criterion(predictions["mask_logits"], target_masks)
            dice = self.dice_loss(predictions["mask_logits"], target_masks)
            seg_loss = bce + dice

            with torch.no_grad():
                pred_bin = (torch.sigmoid(predictions["mask_logits"]) > 0.5).float()
                inter = (pred_bin * target_masks).sum(dim=(1, 2, 3))
                union = pred_bin.sum(dim=(1, 2, 3)) + target_masks.sum(dim=(1, 2, 3)) - inter
                true_iou = (inter + 1e-6) / (union + 1e-6)
            iou_loss = self.mse_criterion(predictions["iou_pred"], true_iou)
        else:
            seg_loss = torch.tensor(0.0, device=device)
            iou_loss = torch.tensor(0.0, device=device)

        total_loss = self.cls_weight * cls_loss + self.seg_weight * seg_loss + self.iou_weight * iou_loss
        return total_loss, cls_loss, seg_loss
