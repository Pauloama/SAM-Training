using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;
using SamTraining.Core.DTOs;
using Xunit;

namespace SamTraining.Tests
{
    public class TestApiFactory : WebApplicationFactory<Program>, IDisposable
    {
        private readonly string _tempRoot;

        public TestApiFactory()
        {
            _tempRoot = Path.Combine(Path.GetTempPath(), $"sam_training_test_{Guid.NewGuid():N}");
            Directory.CreateDirectory(_tempRoot);
        }

        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            var dbPath = Path.Combine(_tempRoot, "test.db");
            var storagePath = Path.Combine(_tempRoot, "storage");

            builder.UseEnvironment("Development");
            builder.UseSetting("DatabaseProvider", "Sqlite");
            builder.UseSetting("ConnectionStrings:DefaultConnection", $"Data Source={dbPath}");
            builder.UseSetting("Storage:BasePath", storagePath);
            builder.UseSetting("MlEngine:ServiceUrl", "");
            builder.UseSetting("Security:WorkerApiKey", "test-worker-key-123");
        }

        protected override void Dispose(bool disposing)
        {
            base.Dispose(disposing);
            try
            {
                if (Directory.Exists(_tempRoot))
                {
                    Directory.Delete(_tempRoot, recursive: true);
                }
            }
            catch
            {
                // Ignore temp cleanup locks on Windows
            }
        }
    }

    public class ApiIntegrationTests : IClassFixture<TestApiFactory>
    {
        private readonly TestApiFactory _factory;
        private readonly HttpClient _client;

        // Valid minimal 2x2 PNG (magic bytes + valid IHDR width=2, height=2)
        private static readonly byte[] ValidPngBytes =
        {
            0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A,
            0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52,
            0x00, 0x00, 0x00, 0x02, 0x00, 0x00, 0x00, 0x02,
            0x08, 0x02, 0x00, 0x00, 0x00, 0xFD, 0xD4, 0x9A,
            0x73, 0x00, 0x00, 0x00, 0x14, 0x49, 0x44, 0x41,
            0x54, 0x78, 0x9C, 0x63, 0xF8, 0xCF, 0xC0, 0x00,
            0x02, 0x18, 0x60, 0x00, 0x00, 0x00, 0x1F, 0x00,
            0x05, 0x58, 0xAA, 0x11, 0x22, 0x00, 0x00, 0x00,
            0x00, 0x49, 0x45, 0x4E, 0x44, 0xAE, 0x42, 0x60,
            0x82
        };

        public ApiIntegrationTests(TestApiFactory factory)
        {
            _factory = factory;
            _client = factory.CreateClient();
        }

        private async Task<string> AuthenticateAsync()
        {
            var resp = await _client.PostAsJsonAsync("/api/auth/login", new LoginRequest
            {
                Username = "admin",
                Password = "FintechSam3!"
            });
            resp.EnsureSuccessStatusCode();
            var login = await resp.Content.ReadFromJsonAsync<LoginResponse>();
            Assert.NotNull(login);
            Assert.False(string.IsNullOrWhiteSpace(login!.AccessToken));
            return login.AccessToken;
        }

        [Fact]
        public async Task ProtectedEndpoints_RequireJwtAuthentication()
        {
            var resp = await _client.GetAsync("/api/categories");
            Assert.Equal(HttpStatusCode.Unauthorized, resp.StatusCode);
        }

        [Fact]
        public async Task HealthEndpoint_ReturnsStructuredJson()
        {
            var resp = await _client.GetAsync("/health");
            Assert.True(resp.StatusCode == HttpStatusCode.OK || resp.StatusCode == HttpStatusCode.ServiceUnavailable);
            var body = await resp.Content.ReadAsStringAsync();
            Assert.Contains("database", body);
            Assert.Contains("ml_engine", body);
        }

        [Fact]
        public async Task RawImageEndpoint_BlocksPathTraversalAttempts()
        {
            var resp = await _client.GetAsync("/api/images/raw/..%2F..%2Fappsettings.json");
            Assert.NotEqual(HttpStatusCode.OK, resp.StatusCode);
            Assert.True(
                resp.StatusCode == HttpStatusCode.Forbidden ||
                resp.StatusCode == HttpStatusCode.BadRequest ||
                resp.StatusCode == HttpStatusCode.NotFound);
        }

        [Fact]
        public async Task Upload_RejectsSvgPayload_AndAcceptsRealPngWithTrueDimensions()
        {
            var token = await AuthenticateAsync();
            using var authed = _factory.CreateClient();
            authed.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);

            var cats = await authed.GetFromJsonAsync<List<CategoryResponse>>("/api/categories");
            Assert.NotNull(cats);
            Assert.NotEmpty(cats!);
            var catId = cats[0].Id;

            // 1. Attempt uploading SVG disguised as .png -> MUST be rejected (400)
            using (var badForm = new MultipartFormDataContent())
            {
                var svgBytes = Encoding.UTF8.GetBytes("<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>");
                var badFile = new ByteArrayContent(svgBytes);
                badFile.Headers.ContentType = new MediaTypeHeaderValue("image/png");
                badForm.Add(badFile, "files", "malicious.png");
                badForm.Add(new StringContent(catId.ToString()), "categoryId");

                var badResp = await authed.PostAsync("/api/images/upload", badForm);
                Assert.Equal(HttpStatusCode.BadRequest, badResp.StatusCode);
            }

            // 2. Upload valid 2x2 PNG -> MUST succeed and record exact dimensions (2x2)
            using (var goodForm = new MultipartFormDataContent())
            {
                var pngContent = new ByteArrayContent(ValidPngBytes);
                pngContent.Headers.ContentType = new MediaTypeHeaderValue("image/png");
                goodForm.Add(pngContent, "files", "credit_card.png");
                goodForm.Add(new StringContent(catId.ToString()), "categoryId");
                goodForm.Add(new StringContent("[0.1,0.1,0.9,0.9]"), "boundingBoxJson");

                var goodResp = await authed.PostAsync("/api/images/upload", goodForm);
                goodResp.EnsureSuccessStatusCode();
                var uploaded = await goodResp.Content.ReadFromJsonAsync<List<DatasetImageResponse>>(new JsonSerializerOptions
                {
                    PropertyNameCaseInsensitive = true,
                    Converters = { new JsonStringEnumConverter() }
                });
                Assert.NotNull(uploaded);
                Assert.Single(uploaded!);
                Assert.Equal(2, uploaded[0].Width);
                Assert.Equal(2, uploaded[0].Height);

                // Verify raw image serves with X-Content-Type-Options: nosniff
                var rawResp = await _client.GetAsync(uploaded[0].Url);
                rawResp.EnsureSuccessStatusCode();
                Assert.Equal("nosniff", string.Join(",", rawResp.Headers.GetValues("X-Content-Type-Options")));
            }
        }

        [Fact]
        public async Task TrainingJob_AtomicClaim_PreventsDoubleExecution_AndRequiresWorkerApiKey()
        {
            var token = await AuthenticateAsync();
            using var authed = _factory.CreateClient();
            authed.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);

            // Ensure at least 1 image exists
            var cats = await authed.GetFromJsonAsync<List<CategoryResponse>>("/api/categories");
            var catId = cats![0].Id;
            using (var form = new MultipartFormDataContent())
            {
                var png = new ByteArrayContent(ValidPngBytes);
                png.Headers.ContentType = new MediaTypeHeaderValue("image/png");
                form.Add(png, "files", "sample_train.png");
                form.Add(new StringContent(catId.ToString()), "categoryId");
                var up = await authed.PostAsync("/api/images/upload", form);
                up.EnsureSuccessStatusCode();
            }

            // Enqueue job
            var enqueueResp = await authed.PostAsJsonAsync("/api/training/jobs", new CreateTrainingJobRequest
            {
                JobName = "UnitTest-SAM3-Job",
                Epochs = 3,
                BatchSize = 2,
                LearningRate = 0.0005,
                FreezeBackbone = true
            });
            Assert.Equal(HttpStatusCode.Created, enqueueResp.StatusCode);

            // Unauthenticated claim MUST fail (401)
            var unauthClaim = await _client.PostAsync("/api/training/jobs/claim", null);
            Assert.Equal(HttpStatusCode.Unauthorized, unauthClaim.StatusCode);

            // First worker claim succeeds and transitions Queued -> Running
            using var workerClient = _factory.CreateClient();
            workerClient.DefaultRequestHeaders.Add("X-Worker-Api-Key", "test-worker-key-123");

            var claim1 = await workerClient.PostAsync("/api/training/jobs/claim", null);
            Assert.Equal(HttpStatusCode.OK, claim1.StatusCode);
            var claimedJson = await claim1.Content.ReadAsStringAsync();
            Assert.Contains("UnitTest-SAM3-Job", claimedJson);
            Assert.Contains("\"epochs\":3", claimedJson);

            // Second worker claim MUST return 204 NoContent (no double execution!)
            var claim2 = await workerClient.PostAsync("/api/training/jobs/claim", null);
            Assert.Equal(HttpStatusCode.NoContent, claim2.StatusCode);
        }
    }
}
