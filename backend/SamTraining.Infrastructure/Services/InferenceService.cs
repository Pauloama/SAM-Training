using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using SamTraining.Core.Entities;
using SamTraining.Core.Interfaces;

namespace SamTraining.Infrastructure.Services
{
    public class InferenceService : IInferenceService
    {
        private readonly IUnitOfWork _unitOfWork;
        private readonly IFileStorageService _storageService;
        private readonly IHttpClientFactory _httpClientFactory;
        private readonly IConfiguration _configuration;
        private readonly ILogger<InferenceService> _logger;

        public InferenceService(
            IUnitOfWork unitOfWork,
            IFileStorageService storageService,
            IHttpClientFactory httpClientFactory,
            IConfiguration configuration,
            ILogger<InferenceService> logger)
        {
            _unitOfWork = unitOfWork;
            _storageService = storageService;
            _httpClientFactory = httpClientFactory;
            _configuration = configuration;
            _logger = logger;
        }

        public async Task<InferenceResultDto> ClassifyAndSegmentAsync(
            Stream imageStream,
            string fileName,
            string? promptJson = null,
            Guid? checkpointJobId = null,
            CancellationToken cancellationToken = default)
        {
            var sw = Stopwatch.StartNew();

            // Buffer image bytes so we can validate magic bytes, save to storage, and forward to ML service
            using var ms = new MemoryStream();
            await imageStream.CopyToAsync(ms, cancellationToken);
            var imageBytes = ms.ToArray();

            if (!ImageValidationHelper.TryValidateAndReadDimensions(imageBytes, out var imgInfo, out var validationError))
            {
                throw new ArgumentException(validationError);
            }

            ms.Position = 0;
            var savedPath = await _storageService.SaveImageAsync(ms, Path.GetFileNameWithoutExtension(fileName) + imgInfo.CanonicalExtension, imgInfo.CanonicalContentType, cancellationToken);
            var physicalPath = _storageService.GetPhysicalPath(savedPath);

            // Fetch categories
            var categories = await _unitOfWork.Categories.GetAllAsync(cancellationToken);
            if (!categories.Any())
            {
                throw new InvalidOperationException("No categories configured in the system.");
            }

            // Resolve checkpoint path: explicit job ID -> latest completed checkpoint -> null (pretrained base)
            TrainingJob? selectedJob = null;
            if (checkpointJobId.HasValue)
            {
                selectedJob = await _unitOfWork.TrainingJobs.GetByIdAsync(checkpointJobId.Value, cancellationToken);
            }
            selectedJob ??= await _unitOfWork.TrainingJobs.GetLatestCompletedWithCheckpointAsync(cancellationToken);

            string? checkpointPhysicalPath = null;
            string modelVersion = "SAM-3-ViT-B-Base";
            if (selectedJob != null && !string.IsNullOrEmpty(selectedJob.CheckpointRelativePath))
            {
                try
                {
                    var candidate = _storageService.GetPhysicalPath(selectedJob.CheckpointRelativePath);
                    if (File.Exists(candidate))
                    {
                        checkpointPhysicalPath = candidate;
                        modelVersion = $"{selectedJob.JobName} ({selectedJob.BaseModel})";
                    }
                }
                catch (UnauthorizedAccessException)
                {
                    _logger.LogWarning("Rejected invalid checkpoint path on job {JobId}", selectedJob.Id);
                }
            }

            MlPredictionPayload? mlResult = null;

            // 1. Primary path: FastAPI ML Engine HTTP Microservice (fast, GPU/RAM cached, Docker-safe, zero command injection)
            var mlServiceUrl = _configuration["MlEngine:ServiceUrl"];
            if (!string.IsNullOrWhiteSpace(mlServiceUrl))
            {
                mlResult = await TryCallFastApiPredictAsync(mlServiceUrl, imageBytes, Path.GetFileName(savedPath), imgInfo.CanonicalContentType, promptJson, checkpointPhysicalPath, cancellationToken);
            }

            // 2. Secondary path: Local Python CLI using safe ArgumentList (ZERO shell string interpolation)
            if (mlResult == null)
            {
                mlResult = await TryCallLocalPythonCliAsync(physicalPath, promptJson, checkpointPhysicalPath, cancellationToken);
            }

            string? predictedCategoryName = mlResult?.Category;
            Guid? predictedCategoryId = null;
            double confidence = mlResult?.Confidence ?? 0.0;
            double? maskIoU = mlResult?.MaskIoU;
            string? maskPath = null;
            string? maskBase64 = mlResult?.MaskBase64;
            string? boundingBoxJson = mlResult?.BoundingBoxJson;
            var classProbabilities = mlResult?.ClassProbabilities ?? new Dictionary<string, double>();
            bool usedFallback = mlResult == null;

            if (!usedFallback && !string.IsNullOrWhiteSpace(maskBase64))
            {
                try
                {
                    var maskBytes = Convert.FromBase64String(maskBase64);
                    maskPath = await _storageService.SaveMaskAsync(maskBytes, fileName, cancellationToken);
                }
                catch (Exception ex)
                {
                    _logger.LogWarning(ex, "Could not decode mask base64 returned by ML engine.");
                }
            }

            if (usedFallback || string.IsNullOrWhiteSpace(predictedCategoryName))
            {
                // Explicit degraded fallback if ML service and local Python are both unavailable
                usedFallback = true;
                var selectedCat = categories.First();
                predictedCategoryId = selectedCat.Id;
                predictedCategoryName = selectedCat.Name;
                confidence = Math.Round(1.0 / categories.Count, 4);
                modelVersion = "Fallback-Offline (ML Engine Unavailable)";
                classProbabilities = categories.ToDictionary(c => c.Name, _ => Math.Round(1.0 / categories.Count, 4));
                boundingBoxJson = "[0.15, 0.20, 0.85, 0.80]";
            }
            else
            {
                var matched = categories.FirstOrDefault(c => c.Name.Equals(predictedCategoryName, StringComparison.OrdinalIgnoreCase));
                if (matched != null)
                {
                    predictedCategoryId = matched.Id;
                }
            }

            sw.Stop();

            var predictionRecord = new InferencePrediction
            {
                ImageRelativePath = savedPath,
                MaskRelativePath = maskPath,
                PredictedCategoryId = predictedCategoryId,
                PredictedCategoryName = predictedCategoryName ?? "Unknown",
                ConfidenceScore = confidence,
                InferenceTimeMs = (int)sw.ElapsedMilliseconds,
                ModelTrainingJobId = selectedJob?.Id ?? checkpointJobId,
                ModelVersion = modelVersion,
                PromptUsedJson = promptJson,
                CreatedAtUtc = DateTime.UtcNow
            };

            await _unitOfWork.InferencePredictions.AddAsync(predictionRecord, cancellationToken);
            await _unitOfWork.CommitAsync(cancellationToken);

            return new InferenceResultDto
            {
                CategoryId = predictedCategoryId,
                CategoryName = predictedCategoryName ?? "Unknown",
                Confidence = confidence,
                MaskIoU = maskIoU,
                ClassProbabilities = classProbabilities,
                MaskRelativePath = maskPath,
                MaskUrl = string.IsNullOrEmpty(maskPath) ? null : _storageService.GetPublicUrl(maskPath),
                MaskBase64Png = maskBase64,
                InferenceTimeMs = (int)sw.ElapsedMilliseconds,
                ModelVersion = modelVersion,
                BoundingBoxJson = boundingBoxJson ?? "[0.15, 0.20, 0.85, 0.80]",
                UsedFallback = usedFallback
            };
        }

        private async Task<MlPredictionPayload?> TryCallFastApiPredictAsync(
            string mlServiceUrl,
            byte[] imageBytes,
            string fileName,
            string contentType,
            string? promptJson,
            string? checkpointPhysicalPath,
            CancellationToken cancellationToken)
        {
            try
            {
                var client = _httpClientFactory.CreateClient("MlEngine");
                using var form = new MultipartFormDataContent();
                var fileContent = new ByteArrayContent(imageBytes);
                fileContent.Headers.ContentType = new MediaTypeHeaderValue(contentType);
                form.Add(fileContent, "file", fileName);
                form.Add(new StringContent(string.IsNullOrWhiteSpace(promptJson) ? "{}" : promptJson), "prompt_json");
                if (!string.IsNullOrWhiteSpace(checkpointPhysicalPath))
                {
                    form.Add(new StringContent(checkpointPhysicalPath), "checkpoint_path");
                }

                var workerKey = _configuration["Security:WorkerApiKey"] ?? "sam3-internal-worker-key-dev";
                using var req = new HttpRequestMessage(HttpMethod.Post, $"{mlServiceUrl.TrimEnd('/')}/predict")
                {
                    Content = form
                };
                req.Headers.Add("X-Worker-Api-Key", workerKey);

                using var resp = await client.SendAsync(req, cancellationToken);
                if (!resp.IsSuccessStatusCode)
                {
                    _logger.LogWarning("FastAPI ML /predict returned {StatusCode}", resp.StatusCode);
                    return null;
                }

                var json = await resp.Content.ReadAsStringAsync(cancellationToken);
                return ParseMlJson(json);
            }
            catch (Exception ex)
            {
                _logger.LogDebug(ex, "FastAPI ML service unavailable at {Url}; falling back to local Python CLI.", mlServiceUrl);
                return null;
            }
        }

        private async Task<MlPredictionPayload?> TryCallLocalPythonCliAsync(
            string physicalPath,
            string? promptJson,
            string? checkpointPhysicalPath,
            CancellationToken cancellationToken)
        {
            var pythonPath = _configuration["MlEngine:PythonPath"] ?? "python";
            var inferenceScript = _configuration["MlEngine:InferenceScript"];

            if (!string.IsNullOrWhiteSpace(inferenceScript) && !Path.IsPathRooted(inferenceScript))
            {
                inferenceScript = Path.GetFullPath(Path.Combine(Directory.GetCurrentDirectory(), inferenceScript));
            }

            if (string.IsNullOrEmpty(inferenceScript) || !File.Exists(inferenceScript))
            {
                var candidate = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "..", "..", "..", "..", "..", "ml-engine", "inference.py"));
                if (File.Exists(candidate))
                {
                    inferenceScript = candidate;
                }
            }

            if (string.IsNullOrEmpty(inferenceScript) || !File.Exists(inferenceScript))
            {
                return null;
            }

            try
            {
                // SAFE ArgumentList: prevents command injection and Windows JSON quote-mangling
                var psi = new ProcessStartInfo
                {
                    FileName = pythonPath,
                    WorkingDirectory = Path.GetDirectoryName(inferenceScript)!,
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    RedirectStandardOutput = true,
                    RedirectStandardError = true
                };
                psi.ArgumentList.Add(inferenceScript);
                psi.ArgumentList.Add("--image");
                psi.ArgumentList.Add(physicalPath);
                psi.ArgumentList.Add("--prompt");
                psi.ArgumentList.Add(string.IsNullOrWhiteSpace(promptJson) ? "{}" : promptJson);

                if (!string.IsNullOrWhiteSpace(checkpointPhysicalPath))
                {
                    psi.ArgumentList.Add("--checkpoint");
                    psi.ArgumentList.Add(checkpointPhysicalPath);
                }

                using var proc = Process.Start(psi);
                if (proc == null) return null;

                var stdoutTask = proc.StandardOutput.ReadToEndAsync(cancellationToken);
                var stderrTask = proc.StandardError.ReadToEndAsync(cancellationToken);
                await proc.WaitForExitAsync(cancellationToken);

                var output = await stdoutTask;
                var stderr = await stderrTask;

                if (proc.ExitCode != 0 || string.IsNullOrWhiteSpace(output))
                {
                    _logger.LogWarning("Python inference CLI exited with code {Code}: {Error}", proc.ExitCode, stderr);
                    return null;
                }

                return ParseMlJson(output);
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "Local Python inference execution failed.");
                return null;
            }
        }

        private static MlPredictionPayload? ParseMlJson(string output)
        {
            using var doc = JsonDocument.Parse(output);
            var root = doc.RootElement;
            if (root.TryGetProperty("error", out _)) return null;

            var payload = new MlPredictionPayload
            {
                Category = root.TryGetProperty("category", out var c) ? c.GetString() : null,
                Confidence = root.TryGetProperty("confidence", out var conf) ? conf.GetDouble() : 0.0,
                MaskIoU = root.TryGetProperty("mask_iou", out var iou) && iou.ValueKind == JsonValueKind.Number ? iou.GetDouble() : null,
                MaskBase64 = root.TryGetProperty("mask_base64", out var m) ? m.GetString() : null,
                BoundingBoxJson = root.TryGetProperty("bounding_box", out var bb) ? bb.GetRawText() : null
            };

            if (root.TryGetProperty("class_probabilities", out var probs) && probs.ValueKind == JsonValueKind.Object)
            {
                foreach (var prop in probs.EnumerateObject())
                {
                    if (prop.Value.ValueKind == JsonValueKind.Number)
                    {
                        payload.ClassProbabilities[prop.Name] = prop.Value.GetDouble();
                    }
                }
            }

            return payload;
        }

        private sealed class MlPredictionPayload
        {
            public string? Category { get; set; }
            public double Confidence { get; set; }
            public double? MaskIoU { get; set; }
            public string? MaskBase64 { get; set; }
            public string? BoundingBoxJson { get; set; }
            public Dictionary<string, double> ClassProbabilities { get; set; } = new();
        }
    }
}
