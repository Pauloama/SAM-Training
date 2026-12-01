"""
SAM 3 FastAPI Microservice
Keeps PyTorch & checkpoints loaded in memory/GPU for low-latency inference
and executes fine-tuning jobs asynchronously with API key protection.
"""

import io
import os
import hmac
import threading
from typing import Optional
import torch
from PIL import Image
from fastapi import FastAPI, File, Form, Header, HTTPException, UploadFile
from pydantic import BaseModel
from inference import SAMInferenceEngine
from training.trainer import SAMTrainer

WORKER_API_KEY = os.environ.get("WORKER_API_KEY", "sam3-internal-worker-key-dev")

app = FastAPI(title="SAM 3 Fintech ML Engine", version="2.0.0")
inference_engine = SAMInferenceEngine(max_cached_models=3)
active_jobs: dict[str, str] = {}
jobs_lock = threading.Lock()


def verify_api_key(x_worker_api_key: Optional[str]):
    if not x_worker_api_key or not hmac.compare_digest(x_worker_api_key, WORKER_API_KEY):
        raise HTTPException(status_code=401, detail="Invalid or missing X-Worker-Api-Key header.")


class TrainRequest(BaseModel):
    job_id: str
    manifest_path: str
    api_url: str = "http://localhost:5000"
    worker_api_key: Optional[str] = None
    epochs: int = 10
    batch_size: int = 4
    learning_rate: float = 0.0001
    freeze_backbone: bool = True
    checkpoint_dir: Optional[str] = None


@app.get("/health")
def health():
    with jobs_lock:
        running = [jid for jid, st in active_jobs.items() if st == "running"]
    return {
        "status": "healthy",
        "device": str(inference_engine.device),
        "cuda_available": torch.cuda.is_available(),
        "torch_version": torch.__version__,
        "cached_models": len(inference_engine._cache),
        "running_jobs": running,
    }


@app.post("/predict")
async def predict(
    file: UploadFile = File(...),
    prompt_json: str = Form("{}"),
    checkpoint_path: Optional[str] = Form(None),
    x_worker_api_key: Optional[str] = Header(default=None),
):
    verify_api_key(x_worker_api_key)

    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="Uploaded image file is empty.")

    try:
        image = Image.open(io.BytesIO(content))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid raster image file: {exc}")

    return inference_engine.predict_pil(
        image,
        checkpoint_path=checkpoint_path,
        prompt_json=prompt_json,
    )


@app.post("/train")
def trigger_training(
    req: TrainRequest,
    x_worker_api_key: Optional[str] = Header(default=None),
):
    verify_api_key(x_worker_api_key)

    with jobs_lock:
        if active_jobs.get(req.job_id) == "running":
            return {"accepted": False, "message": "Job is already running."}
        active_jobs[req.job_id] = "running"

    def _run_bg():
        try:
            trainer = SAMTrainer(
                job_id=req.job_id,
                manifest_path=req.manifest_path,
                api_url=req.api_url,
                worker_api_key=req.worker_api_key or WORKER_API_KEY,
                epochs=req.epochs,
                batch_size=req.batch_size,
                learning_rate=req.learning_rate,
                freeze_backbone=req.freeze_backbone,
                checkpoint_dir=req.checkpoint_dir,
            )
            trainer.run()
            with jobs_lock:
                active_jobs[req.job_id] = "completed"
        except Exception:
            with jobs_lock:
                active_jobs[req.job_id] = "failed"

    t = threading.Thread(target=_run_bg, daemon=True, name=f"sam-train-{req.job_id[:8]}")
    t.start()
    return {"accepted": True, "job_id": req.job_id, "device": str(inference_engine.device)}
