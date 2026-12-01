"""
SAM 3 Standalone Training Worker
Atomically claims queued jobs from the ASP.NET Core API using X-Worker-Api-Key
and passes all job hyperparameters (epochs, batchSize, learningRate, freezeBackbone).
"""

import os
import argparse
import time
import requests
from training.trainer import SAMTrainer

DEFAULT_WORKER_KEY = os.environ.get("WORKER_API_KEY", "sam3-internal-worker-key-dev")


def run_single_job(
    job_id: str,
    manifest_path: str,
    api_url: str,
    worker_key: str = DEFAULT_WORKER_KEY,
    epochs: int = 10,
    batch_size: int = 4,
    learning_rate: float = 0.0001,
    freeze_backbone: bool = True,
    checkpoint_dir: str = None,
):
    trainer = SAMTrainer(
        job_id=job_id,
        manifest_path=manifest_path,
        api_url=api_url,
        worker_api_key=worker_key,
        epochs=epochs,
        batch_size=batch_size,
        learning_rate=learning_rate,
        freeze_backbone=freeze_backbone,
        checkpoint_dir=checkpoint_dir,
    )
    trainer.run()


def run_daemon(api_url: str, worker_key: str, poll_interval: int = 5):
    api_url = api_url.rstrip("/")
    headers = {"X-Worker-Api-Key": worker_key}
    print(f"[SAM Worker Daemon] Polling {api_url}/api/training/jobs/claim every {poll_interval}s...")

    while True:
        try:
            resp = requests.post(f"{api_url}/api/training/jobs/claim", headers=headers, timeout=10)
            if resp.status_code == 200 and resp.text:
                job_data = resp.json()
                if job_data and "id" in job_data:
                    job_id = job_data["id"]
                    default_storage = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "storage"))
                    storage_root = os.environ.get("STORAGE_BASE_PATH", default_storage)
                    manifest = job_data.get("manifestPath") or os.path.join(
                        storage_root, "exports", job_id, "sam_dataset_manifest.json"
                    )
                    checkpoint_dir = os.path.join(storage_root, "checkpoints")

                    print(
                        f"[SAM Worker Daemon] Claimed Job {job_id} | "
                        f"Epochs={job_data.get('epochs', 10)}, BS={job_data.get('batchSize', 4)}, "
                        f"LR={job_data.get('learningRate', 0.0001)}, Freeze={job_data.get('freezeBackbone', True)}"
                    )
                    run_single_job(
                        job_id=job_id,
                        manifest_path=manifest,
                        api_url=api_url,
                        worker_key=worker_key,
                        epochs=job_data.get("epochs", 10),
                        batch_size=job_data.get("batchSize", 4),
                        learning_rate=job_data.get("learningRate", 0.0001),
                        freeze_backbone=job_data.get("freezeBackbone", True),
                        checkpoint_dir=checkpoint_dir,
                    )
            time.sleep(poll_interval)
        except KeyboardInterrupt:
            print("[SAM Worker Daemon] Exiting cleanly...")
            break
        except Exception as e:
            print(f"[SAM Worker Daemon] Polling tick error: {e}")
            time.sleep(poll_interval)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="SAM 3 Fine-Tuning Worker")
    parser.add_argument("--job-id", type=str, help="Job UUID to process")
    parser.add_argument("--manifest", type=str, help="Path to exported dataset manifest")
    parser.add_argument("--api-url", type=str, default=os.environ.get("API_URL", "http://localhost:5000"))
    parser.add_argument("--api-key", type=str, default=DEFAULT_WORKER_KEY)
    parser.add_argument("--epochs", type=int, default=10)
    parser.add_argument("--batch-size", type=int, default=4)
    parser.add_argument("--lr", type=float, default=0.0001)
    parser.add_argument("--freeze-backbone", action="store_true", default=True)
    parser.add_argument("--daemon", action="store_true", help="Run as background polling daemon")
    parser.add_argument("--interval", type=int, default=5, help="Daemon polling interval in seconds")

    args = parser.parse_args()

    if args.daemon:
        run_daemon(args.api_url, args.api_key, args.interval)
    elif args.job_id and args.manifest:
        run_single_job(
            job_id=args.job_id,
            manifest_path=args.manifest,
            api_url=args.api_url,
            worker_key=args.api_key,
            epochs=args.epochs,
            batch_size=args.batch_size,
            learning_rate=args.lr,
            freeze_backbone=args.freeze_backbone,
        )
    else:
        print("Usage: python worker.py --daemon OR python worker.py --job-id <uuid> --manifest <path>")
