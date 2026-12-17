using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

#pragma warning disable CA1814 // Prefer jagged arrays over multidimensional

namespace SamTraining.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class InitialCreate : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "categories",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    Name = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    Code = table.Column<string>(type: "character varying(50)", maxLength: 50, nullable: true),
                    Description = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: true),
                    ColorHex = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false, defaultValue: "#10B981"),
                    IconName = table.Column<string>(type: "text", nullable: true),
                    CreatedAtUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    UpdatedAtUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_categories", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "training_jobs",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    JobName = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                    Description = table.Column<string>(type: "text", nullable: true),
                    Status = table.Column<int>(type: "integer", nullable: false),
                    BaseModel = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false, defaultValue: "SAM-3-ViT-B"),
                    Epochs = table.Column<int>(type: "integer", nullable: false),
                    BatchSize = table.Column<int>(type: "integer", nullable: false),
                    LearningRate = table.Column<double>(type: "double precision", nullable: false),
                    FreezeBackbone = table.Column<bool>(type: "boolean", nullable: false),
                    TotalSamples = table.Column<int>(type: "integer", nullable: false),
                    CurrentEpoch = table.Column<int>(type: "integer", nullable: false),
                    BestAccuracy = table.Column<double>(type: "double precision", nullable: true),
                    BestMeanIoU = table.Column<double>(type: "double precision", nullable: true),
                    CurrentLoss = table.Column<double>(type: "double precision", nullable: true),
                    CheckpointRelativePath = table.Column<string>(type: "text", nullable: true),
                    ManifestRelativePath = table.Column<string>(type: "character varying(1000)", maxLength: 1000, nullable: true),
                    ConfigJson = table.Column<string>(type: "text", nullable: true),
                    Logs = table.Column<string>(type: "text", nullable: true),
                    ErrorMessage = table.Column<string>(type: "text", nullable: true),
                    StartedAtUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    CompletedAtUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    CreatedAtUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    UpdatedAtUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_training_jobs", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "dataset_images",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    FileName = table.Column<string>(type: "character varying(255)", maxLength: 255, nullable: false),
                    OriginalFileName = table.Column<string>(type: "character varying(255)", maxLength: 255, nullable: false),
                    ContentType = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    FileSizeBytes = table.Column<long>(type: "bigint", nullable: false),
                    RelativePath = table.Column<string>(type: "character varying(1000)", maxLength: 1000, nullable: false),
                    ThumbnailRelativePath = table.Column<string>(type: "text", nullable: true),
                    MaskRelativePath = table.Column<string>(type: "text", nullable: true),
                    Width = table.Column<int>(type: "integer", nullable: false),
                    Height = table.Column<int>(type: "integer", nullable: false),
                    CategoryId = table.Column<Guid>(type: "uuid", nullable: false),
                    Split = table.Column<int>(type: "integer", nullable: false),
                    Source = table.Column<int>(type: "integer", nullable: false),
                    BoundingBoxJson = table.Column<string>(type: "text", nullable: true),
                    PromptPointsJson = table.Column<string>(type: "text", nullable: true),
                    MetadataJson = table.Column<string>(type: "text", nullable: true),
                    CreatedAtUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    UpdatedAtUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_dataset_images", x => x.Id);
                    table.ForeignKey(
                        name: "FK_dataset_images_categories_CategoryId",
                        column: x => x.CategoryId,
                        principalTable: "categories",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateTable(
                name: "inference_predictions",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    ImageRelativePath = table.Column<string>(type: "character varying(1000)", maxLength: 1000, nullable: false),
                    MaskRelativePath = table.Column<string>(type: "text", nullable: true),
                    PredictedCategoryId = table.Column<Guid>(type: "uuid", nullable: true),
                    PredictedCategoryName = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    ConfidenceScore = table.Column<double>(type: "double precision", nullable: false),
                    InferenceTimeMs = table.Column<int>(type: "integer", nullable: false),
                    ModelTrainingJobId = table.Column<Guid>(type: "uuid", nullable: true),
                    ModelVersion = table.Column<string>(type: "text", nullable: false),
                    MaskPolygonGeoJson = table.Column<string>(type: "text", nullable: true),
                    PromptUsedJson = table.Column<string>(type: "text", nullable: true),
                    CreatedAtUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    UpdatedAtUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_inference_predictions", x => x.Id);
                    table.ForeignKey(
                        name: "FK_inference_predictions_categories_PredictedCategoryId",
                        column: x => x.PredictedCategoryId,
                        principalTable: "categories",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.SetNull);
                });

            migrationBuilder.CreateTable(
                name: "training_logs",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    TrainingJobId = table.Column<Guid>(type: "uuid", nullable: false),
                    Epoch = table.Column<int>(type: "integer", nullable: false),
                    Level = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false, defaultValue: "INFO"),
                    Message = table.Column<string>(type: "character varying(2000)", maxLength: 2000, nullable: false),
                    TimestampUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    CreatedAtUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    UpdatedAtUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_training_logs", x => x.Id);
                    table.ForeignKey(
                        name: "FK_training_logs_training_jobs_TrainingJobId",
                        column: x => x.TrainingJobId,
                        principalTable: "training_jobs",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "training_metrics",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    TrainingJobId = table.Column<Guid>(type: "uuid", nullable: false),
                    Epoch = table.Column<int>(type: "integer", nullable: false),
                    Step = table.Column<int>(type: "integer", nullable: false),
                    TrainLoss = table.Column<double>(type: "double precision", nullable: false),
                    ValLoss = table.Column<double>(type: "double precision", nullable: true),
                    Accuracy = table.Column<double>(type: "double precision", nullable: true),
                    MeanIoU = table.Column<double>(type: "double precision", nullable: true),
                    LearningRate = table.Column<double>(type: "double precision", nullable: false),
                    TimestampUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    CreatedAtUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    UpdatedAtUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_training_metrics", x => x.Id);
                    table.ForeignKey(
                        name: "FK_training_metrics_training_jobs_TrainingJobId",
                        column: x => x.TrainingJobId,
                        principalTable: "training_jobs",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.InsertData(
                table: "categories",
                columns: new[] { "Id", "Code", "ColorHex", "CreatedAtUtc", "Description", "IconName", "Name", "UpdatedAtUtc" },
                values: new object[,]
                {
                    { new Guid("11111111-1111-1111-1111-111111111111"), "FIN-CC-01", "#10B981", new DateTime(2026, 1, 1, 0, 0, 0, 0, DateTimeKind.Utc), "Physical and virtual payment credit/debit cards", "credit-card", "Credit Card", null },
                    { new Guid("22222222-2222-2222-2222-222222222222"), "KYC-ID-02", "#06B6D4", new DateTime(2026, 1, 1, 0, 0, 0, 0, DateTimeKind.Utc), "Official government identification documents, passports and driver licenses", "badge-check", "Identity Document (RG/CNH)", null },
                    { new Guid("33333333-3333-3333-3333-333333333333"), "FIN-REC-03", "#6366F1", new DateTime(2026, 1, 1, 0, 0, 0, 0, DateTimeKind.Utc), "Invoices, retail receipts and fiscal slips for expense auditing", "receipt", "Fiscal Invoice / Receipt", null },
                    { new Guid("44444444-4444-4444-4444-444444444444"), "FIN-CASH-04", "#F59E0B", new DateTime(2026, 1, 1, 0, 0, 0, 0, DateTimeKind.Utc), "Physical paper bills and banknotes for counterfeit analysis", "banknote", "Banknote / Currency", null },
                    { new Guid("55555555-5555-5555-5555-555555555555"), "LEG-SIG-05", "#EC4899", new DateTime(2026, 1, 1, 0, 0, 0, 0, DateTimeKind.Utc), "Signed checks and loan/credit contract authorization pages", "file-signature", "Contract Signature Check", null }
                });

            migrationBuilder.CreateIndex(
                name: "IX_categories_Name",
                table: "categories",
                column: "Name",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_dataset_images_CategoryId",
                table: "dataset_images",
                column: "CategoryId");

            migrationBuilder.CreateIndex(
                name: "IX_dataset_images_CreatedAtUtc",
                table: "dataset_images",
                column: "CreatedAtUtc");

            migrationBuilder.CreateIndex(
                name: "IX_dataset_images_Split",
                table: "dataset_images",
                column: "Split");

            migrationBuilder.CreateIndex(
                name: "IX_inference_predictions_CreatedAtUtc",
                table: "inference_predictions",
                column: "CreatedAtUtc");

            migrationBuilder.CreateIndex(
                name: "IX_inference_predictions_PredictedCategoryId",
                table: "inference_predictions",
                column: "PredictedCategoryId");

            migrationBuilder.CreateIndex(
                name: "IX_training_jobs_CreatedAtUtc",
                table: "training_jobs",
                column: "CreatedAtUtc");

            migrationBuilder.CreateIndex(
                name: "IX_training_jobs_Status",
                table: "training_jobs",
                column: "Status");

            migrationBuilder.CreateIndex(
                name: "IX_training_logs_TrainingJobId_TimestampUtc",
                table: "training_logs",
                columns: new[] { "TrainingJobId", "TimestampUtc" });

            migrationBuilder.CreateIndex(
                name: "IX_training_metrics_TrainingJobId_Epoch_Step",
                table: "training_metrics",
                columns: new[] { "TrainingJobId", "Epoch", "Step" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "dataset_images");

            migrationBuilder.DropTable(
                name: "inference_predictions");

            migrationBuilder.DropTable(
                name: "training_logs");

            migrationBuilder.DropTable(
                name: "training_metrics");

            migrationBuilder.DropTable(
                name: "categories");

            migrationBuilder.DropTable(
                name: "training_jobs");
        }
    }
}
