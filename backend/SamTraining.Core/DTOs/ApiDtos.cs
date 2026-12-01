using System;
using System.Collections.Generic;
using System.ComponentModel.DataAnnotations;
using SamTraining.Core.Enums;

namespace SamTraining.Core.DTOs
{
    public class PagedResult<T>
    {
        public IReadOnlyList<T> Items { get; set; } = new List<T>();
        public int TotalCount { get; set; }
        public int PageIndex { get; set; }
        public int PageSize { get; set; }
        public int TotalPages => (int)Math.Ceiling((double)TotalCount / (PageSize > 0 ? PageSize : 1));
        public bool HasPreviousPage => PageIndex > 1;
        public bool HasNextPage => PageIndex < TotalPages;
    }

    public class LoginRequest
    {
        [Required]
        [StringLength(100, MinimumLength = 3)]
        public string Username { get; set; } = string.Empty;

        [Required]
        [StringLength(200, MinimumLength = 4)]
        public string Password { get; set; } = string.Empty;
    }

    public class LoginResponse
    {
        public string AccessToken { get; set; } = string.Empty;
        public string TokenType { get; set; } = "Bearer";
        public DateTime ExpiresAtUtc { get; set; }
        public string Username { get; set; } = string.Empty;
        public string Role { get; set; } = string.Empty;
    }

    public class CreateCategoryRequest
    {
        [Required]
        [StringLength(100, MinimumLength = 2)]
        public string Name { get; set; } = string.Empty;

        [StringLength(50)]
        public string? Code { get; set; }

        [StringLength(500)]
        public string? Description { get; set; }

        [RegularExpression("^#[0-9A-Fa-f]{6}$", ErrorMessage = "ColorHex must be a valid 6-digit hex color (e.g., #10B981).")]
        public string ColorHex { get; set; } = "#10B981";

        [StringLength(50)]
        public string? IconName { get; set; } = "tag";
    }

    public class CategoryResponse
    {
        public Guid Id { get; set; }
        public string Name { get; set; } = string.Empty;
        public string? Code { get; set; }
        public string? Description { get; set; }
        public string ColorHex { get; set; } = "#10B981";
        public string? IconName { get; set; }
        public int ImageCount { get; set; }
        public DateTime CreatedAtUtc { get; set; }
    }

    public class DatasetImageResponse
    {
        public Guid Id { get; set; }
        public string FileName { get; set; } = string.Empty;
        public string OriginalFileName { get; set; } = string.Empty;
        public string Url { get; set; } = string.Empty;
        public string? MaskUrl { get; set; }
        public long FileSizeBytes { get; set; }
        public int Width { get; set; }
        public int Height { get; set; }
        public Guid CategoryId { get; set; }
        public string CategoryName { get; set; } = string.Empty;
        public string CategoryColor { get; set; } = string.Empty;
        public DatasetSplit Split { get; set; }
        public CaptureSource Source { get; set; }
        public string? BoundingBoxJson { get; set; }
        public string? PromptPointsJson { get; set; }
        public string? MetadataJson { get; set; }
        public DateTime CreatedAtUtc { get; set; }
    }

    public class DatasetOverviewStatsResponse
    {
        public int TotalImages { get; set; }
        public int TotalCategories { get; set; }
        public int TrainCount { get; set; }
        public int ValidationCount { get; set; }
        public int TestCount { get; set; }
        public Dictionary<string, int> CategoryDistribution { get; set; } = new();
        public double HealthScorePercentage { get; set; }
        public string RecommendedAction { get; set; } = string.Empty;
    }

    public class CreateTrainingJobRequest
    {
        [StringLength(200)]
        public string JobName { get; set; } = string.Empty;

        [StringLength(500)]
        public string? Description { get; set; }

        [StringLength(100)]
        public string BaseModel { get; set; } = "SAM-3-ViT-B";

        [Range(1, 200)]
        public int Epochs { get; set; } = 15;

        [Range(1, 64)]
        public int BatchSize { get; set; } = 4;

        [Range(1e-7, 1.0)]
        public double LearningRate { get; set; } = 0.0001;

        public bool FreezeBackbone { get; set; } = true;
    }

    public class TrainingJobResponse
    {
        public Guid Id { get; set; }
        public string JobName { get; set; } = string.Empty;
        public string? Description { get; set; }
        public TrainingJobStatus Status { get; set; }
        public string BaseModel { get; set; } = string.Empty;
        public int Epochs { get; set; }
        public int BatchSize { get; set; }
        public double LearningRate { get; set; }
        public bool FreezeBackbone { get; set; }
        public int TotalSamples { get; set; }
        public int CurrentEpoch { get; set; }
        public double? BestAccuracy { get; set; }
        public double? BestMeanIoU { get; set; }
        public double? CurrentLoss { get; set; }
        public string? CheckpointUrl { get; set; }
        public string? CheckpointRelativePath { get; set; }
        public string? ManifestPath { get; set; }
        public string? Logs { get; set; }
        public string? ErrorMessage { get; set; }
        public DateTime? StartedAtUtc { get; set; }
        public DateTime? CompletedAtUtc { get; set; }
        public DateTime CreatedAtUtc { get; set; }
        public IReadOnlyList<TrainingMetricResponse> Metrics { get; set; } = new List<TrainingMetricResponse>();
    }

    public class TrainingMetricResponse
    {
        public int Epoch { get; set; }
        public int Step { get; set; }
        public double TrainLoss { get; set; }
        public double? ValLoss { get; set; }
        public double? Accuracy { get; set; }
        public double? MeanIoU { get; set; }
        public double LearningRate { get; set; }
        public DateTime TimestampUtc { get; set; }
    }

    public class UpdateTrainingProgressDto
    {
        [Range(0, 1000)]
        public int Epoch { get; set; }

        [Range(0, 1000000)]
        public int Step { get; set; }

        public double TrainLoss { get; set; }
        public double? ValLoss { get; set; }
        public double? Accuracy { get; set; }
        public double? MeanIoU { get; set; }
        public double? LearningRate { get; set; }
        public string? LogMessage { get; set; }
    }

    public class CompleteTrainingJobDto
    {
        [Required]
        public string CheckpointPath { get; set; } = string.Empty;
        public double? BestAccuracy { get; set; }
        public double? BestMeanIoU { get; set; }
    }

    public class FailTrainingJobDto
    {
        [Required]
        public string ErrorMessage { get; set; } = string.Empty;
    }
}
