using System;
using System.Collections.Generic;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Diagnostics.HealthChecks;

namespace SamTraining.Api.HealthChecks
{
    public class MlEngineHealthCheck : IHealthCheck
    {
        private readonly IHttpClientFactory _httpClientFactory;
        private readonly IConfiguration _configuration;

        public MlEngineHealthCheck(IHttpClientFactory httpClientFactory, IConfiguration configuration)
        {
            _httpClientFactory = httpClientFactory;
            _configuration = configuration;
        }

        public async Task<HealthCheckResult> CheckHealthAsync(
            HealthCheckContext context,
            CancellationToken cancellationToken = default)
        {
            var mlUrl = _configuration["MlEngine:ServiceUrl"];
            if (string.IsNullOrWhiteSpace(mlUrl))
            {
                return HealthCheckResult.Degraded("MlEngine:ServiceUrl is not configured (CLI fallback mode).");
            }

            try
            {
                var client = _httpClientFactory.CreateClient("MlEngine");
                using var cts = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
                cts.CancelAfter(TimeSpan.FromSeconds(3));

                var resp = await client.GetAsync($"{mlUrl.TrimEnd('/')}/health", cts.Token);
                if (resp.IsSuccessStatusCode)
                {
                    var body = await resp.Content.ReadAsStringAsync(cts.Token);
                    return HealthCheckResult.Healthy("FastAPI ML Engine is online.", new Dictionary<string, object>
                    {
                        ["url"] = mlUrl,
                        ["details"] = body
                    });
                }

                return HealthCheckResult.Degraded($"FastAPI ML Engine returned HTTP {(int)resp.StatusCode}.");
            }
            catch (Exception ex)
            {
                return HealthCheckResult.Degraded($"FastAPI ML Engine unreachable at {mlUrl}: {ex.Message}");
            }
        }
    }
}
