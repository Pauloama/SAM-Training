using System;
using System.IO;
using System.Net.Http;
using System.Net.Http.Json;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using SamTraining.Core.Entities;
using SamTraining.Core.Enums;
using SamTraining.Core.Interfaces;

namespace SamTraining.Infrastructure.Services
{
    public class TrainingCoordinatorService : ITrainingCoordinatorService
    {
        private const int MaxInlineLogsLength = 16_000;

        private readonly IUnitOfWork _unitOfWork;
        private readonly IDatasetExportService _exportService;
        private readonly IFileStorageService _storageService;
        private readonly IHttpClientFactory _httpClientFactory;
        private readonly ITrainingNotificationService _notifier;
        private readonly IConfiguration _configuration;
        private readonly ILogger<TrainingCoordinatorService> _logger;

        public TrainingCoordinatorService(
            IUnitOfWork unitOfWork,
            IDatasetExportService exportService,
            IFileStorageService storageService,
            IHttpClientFactory httpClientFactory,
            ITrainingNotificationService notifier,
            IConfiguration configuration,
            ILogger<TrainingCoordinatorService> logger)
        {
            _unitOfWork = unitOfWork;
            _exportService = exportService;
            _storageService = storageService;
            _httpClientFactory = httpClientFactory;
            _notifier = notifier;
            _configuration = configuration;
            _logger = logger;
        }

        public async Task<Guid> EnqueueTrainingJobAsync(
            string jobName,
            string? description,
            string baseModel,
            int epochs,
            int batchSize,
            double learningRate,
            bool freezeBackbone,
            CancellationToken cancellationToken = default)
        {
            var totalImages = await _unitOfWork.DatasetImages.CountAsync(cancellationToken: cancellationToken);

            var jobId = Guid.NewGuid();
            var manifestRelativePath = $"exports/{jobId}/sam_dataset_manifest.json";

            var job = new TrainingJob
            {
                Id = jobId,
                JobName = string.IsNullOrWhiteSpace(jobName) ? $"SAM3-Run-{DateTime.UtcNow:yyyyMMddHHmmss}" : jobName.Trim(),
                Description = description?.Trim(),
                Status = TrainingJobStatus.Queued,
                BaseModel = string.IsNullOrWhiteSpace(baseModel) ? "SAM-3-ViT-B" : baseModel.Trim(),
                Epochs = Math.Clamp(epochs, 1, 200),
                BatchSize = Math.Clamp(batchSize, 1, 64),
                LearningRate = learningRate is > 0 and <= 1.0 ? learningRate : 0.0001,
                FreezeBackbone = freezeBackbone,
                TotalSamples = totalImages,
                CurrentEpoch = 0,
                ManifestRelativePath = manifestRelativePath,
                CreatedAtUtc = DateTime.UtcNow
            };

            // Export dataset manifest before committing so ML workers never read a missing file
            var exportDir = Path.Combine(_storageService.GetPhysicalPath("exports"), job.Id.ToString());
            var manifestPhysicalPath = await _exportService.ExportDatasetManifestAsync(exportDir, cancellationToken);

            await _unitOfWork.TrainingJobs.AddAsync(job, cancellationToken);
            await _unitOfWork.TrainingLogs.AddAsync(new TrainingLog
            {
                TrainingJobId = job.Id,
                Epoch = 0,
                Level = "INFO",
                Message = $"Job enqueued with {totalImages} samples (Epochs={job.Epochs}, BatchSize={job.BatchSize}, LR={job.LearningRate}, FreezeBackbone={job.FreezeBackbone}).",
                TimestampUtc = DateTime.UtcNow
            }, cancellationToken);
            await _unitOfWork.CommitAsync(cancellationToken);

            _logger.LogInformation("Enqueued Training Job {JobId} with {TotalImages} images", job.Id, totalImages);

            await _notifier.NotifyJobUpdatedAsync(job.Id, new
            {
                jobId = job.Id,
                status = job.Status.ToString(),
                currentEpoch = job.CurrentEpoch,
                epochs = job.Epochs,
                eventType = "enqueued"
            }, cancellationToken);

            // Optionally notify FastAPI ML service asynchronously (non-blocking).
            // If FastAPI is online it claims the job atomically; if offline, worker.py --daemon claims it.
            var mlServiceUrl = _configuration["MlEngine:ServiceUrl"];
            if (!string.IsNullOrWhiteSpace(mlServiceUrl))
            {
                _ = TryNotifyMlServiceAsync(mlServiceUrl, job, manifestPhysicalPath);
            }

            return job.Id;
        }

        public async Task UpdateJobProgressAsync(
            Guid jobId,
            int epoch,
            int step,
            double trainLoss,
            double? valLoss,
            double? accuracy,
            double? meanIoU,
            string? logMessage,
            CancellationToken cancellationToken = default)
        {
            var job = await _unitOfWork.TrainingJobs.GetByIdAsync(jobId, cancellationToken);
            if (job == null) return;

            if (job.Status == TrainingJobStatus.Queued)
            {
                job.Status = TrainingJobStatus.Running;
                job.StartedAtUtc = DateTime.UtcNow;
            }

            job.CurrentEpoch = epoch;
            job.CurrentLoss = trainLoss;
            if (accuracy.HasValue && (job.BestAccuracy == null || accuracy > job.BestAccuracy))
            {
                job.BestAccuracy = accuracy;
            }
            if (meanIoU.HasValue && (job.BestMeanIoU == null || meanIoU > job.BestMeanIoU))
            {
                job.BestMeanIoU = meanIoU;
            }

            var formattedLine = string.IsNullOrWhiteSpace(logMessage)
                ? $"[{DateTime.UtcNow:HH:mm:ss}] Epoch {epoch}/{job.Epochs} - Loss: {trainLoss:F4}"
                : $"[{DateTime.UtcNow:HH:mm:ss}] Epoch {epoch}/{job.Epochs} - Loss: {trainLoss:F4} - {logMessage}";

            await _unitOfWork.TrainingLogs.AddAsync(new TrainingLog
            {
                TrainingJobId = jobId,
                Epoch = epoch,
                Level = "INFO",
                Message = formattedLine,
                TimestampUtc = DateTime.UtcNow
            }, cancellationToken);

            job.Logs = AppendCappedLog(job.Logs, formattedLine);

            var metric = new TrainingMetric
            {
                TrainingJobId = jobId,
                Epoch = epoch,
                Step = step,
                TrainLoss = trainLoss,
                ValLoss = valLoss,
                Accuracy = accuracy,
                MeanIoU = meanIoU,
                LearningRate = job.LearningRate,
                TimestampUtc = DateTime.UtcNow
            };

            await _unitOfWork.TrainingMetrics.AddAsync(metric, cancellationToken);
            _unitOfWork.TrainingJobs.Update(job);
            await _unitOfWork.CommitAsync(cancellationToken);

            await _notifier.NotifyJobUpdatedAsync(jobId, new
            {
                jobId,
                status = job.Status.ToString(),
                currentEpoch = job.CurrentEpoch,
                epochs = job.Epochs,
                trainLoss,
                valLoss,
                accuracy,
                meanIoU,
                bestAccuracy = job.BestAccuracy,
                bestMeanIoU = job.BestMeanIoU,
                logLine = formattedLine,
                eventType = "progress"
            }, cancellationToken);
        }

        public async Task MarkJobCompletedAsync(
            Guid jobId,
            string checkpointPath,
            double? bestAccuracy,
            double? bestMeanIoU,
            CancellationToken cancellationToken = default)
        {
            var job = await _unitOfWork.TrainingJobs.GetByIdAsync(jobId, cancellationToken);
            if (job == null) return;

            job.Status = TrainingJobStatus.Completed;
            job.CheckpointRelativePath = checkpointPath;
            job.CompletedAtUtc = DateTime.UtcNow;
            if (bestAccuracy.HasValue) job.BestAccuracy = bestAccuracy.Value;
            if (bestMeanIoU.HasValue) job.BestMeanIoU = bestMeanIoU.Value;

            var line = $"[{DateTime.UtcNow:HH:mm:ss}] Fine-tuning completed successfully! Checkpoint saved to: {checkpointPath}";
            await _unitOfWork.TrainingLogs.AddAsync(new TrainingLog
            {
                TrainingJobId = jobId,
                Epoch = job.CurrentEpoch,
                Level = "SUCCESS",
                Message = line,
                TimestampUtc = DateTime.UtcNow
            }, cancellationToken);

            job.Logs = AppendCappedLog(job.Logs, line);

            _unitOfWork.TrainingJobs.Update(job);
            await _unitOfWork.CommitAsync(cancellationToken);
            _logger.LogInformation("Training Job {JobId} completed", jobId);

            await _notifier.NotifyJobUpdatedAsync(jobId, new
            {
                jobId,
                status = job.Status.ToString(),
                checkpointPath,
                bestAccuracy = job.BestAccuracy,
                bestMeanIoU = job.BestMeanIoU,
                logLine = line,
                eventType = "completed"
            }, cancellationToken);
        }

        public async Task MarkJobFailedAsync(Guid jobId, string errorMessage, CancellationToken cancellationToken = default)
        {
            var job = await _unitOfWork.TrainingJobs.GetByIdAsync(jobId, cancellationToken);
            if (job == null) return;

            job.Status = TrainingJobStatus.Failed;
            job.ErrorMessage = errorMessage;
            job.CompletedAtUtc = DateTime.UtcNow;

            var line = $"[{DateTime.UtcNow:HH:mm:ss}] ERROR: {errorMessage}";
            await _unitOfWork.TrainingLogs.AddAsync(new TrainingLog
            {
                TrainingJobId = jobId,
                Epoch = job.CurrentEpoch,
                Level = "ERROR",
                Message = line,
                TimestampUtc = DateTime.UtcNow
            }, cancellationToken);

            job.Logs = AppendCappedLog(job.Logs, line);

            _unitOfWork.TrainingJobs.Update(job);
            await _unitOfWork.CommitAsync(cancellationToken);
            _logger.LogError("Training Job {JobId} failed: {Error}", jobId, errorMessage);

            await _notifier.NotifyJobUpdatedAsync(jobId, new
            {
                jobId,
                status = job.Status.ToString(),
                errorMessage,
                logLine = line,
                eventType = "failed"
            }, cancellationToken);
        }

        private async Task TryNotifyMlServiceAsync(string mlServiceUrl, TrainingJob job, string manifestPhysicalPath)
        {
            try
            {
                var client = _httpClientFactory.CreateClient("MlEngine");
                var workerKey = _configuration["Security:WorkerApiKey"] ?? "sam3-internal-worker-key-dev";
                var apiPublicUrl = _configuration["MlEngine:CallbackApiUrl"] ?? "http://localhost:5000";

                using var request = new HttpRequestMessage(HttpMethod.Post, $"{mlServiceUrl.TrimEnd('/')}/train");
                request.Headers.Add("X-Worker-Api-Key", workerKey);
                request.Content = JsonContent.Create(new
                {
                    job_id = job.Id.ToString(),
                    manifest_path = manifestPhysicalPath,
                    api_url = apiPublicUrl,
                    worker_api_key = workerKey,
                    epochs = job.Epochs,
                    batch_size = job.BatchSize,
                    learning_rate = job.LearningRate,
                    freeze_backbone = job.FreezeBackbone,
                    checkpoint_dir = _storageService.GetPhysicalPath("checkpoints")
                });

                var response = await client.SendAsync(request);
                if (response.IsSuccessStatusCode)
                {
                    _logger.LogInformation("Dispatched Training Job {JobId} to FastAPI ML service.", job.Id);
                }
                else
                {
                    _logger.LogWarning("ML service returned {Status} for job {JobId}; job remains queued for worker daemon.", response.StatusCode, job.Id);
                }
            }
            catch (Exception ex)
            {
                _logger.LogInformation("FastAPI ML service not reachable at {Url} ({Reason}). Job {JobId} remains Queued for worker daemon.", mlServiceUrl, ex.Message, job.Id);
            }
        }

        private static string AppendCappedLog(string? existing, string line)
        {
            var combined = string.IsNullOrEmpty(existing) ? line + "\n" : existing + line + "\n";
            if (combined.Length > MaxInlineLogsLength)
            {
                return combined[^MaxInlineLogsLength..];
            }
            return combined;
        }
    }
}
