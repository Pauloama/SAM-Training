using System;
using System.Security.Cryptography;
using System.Text;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace SamTraining.Api.Security
{
    /// <summary>
    /// Protects internal ML worker webhooks using constant-time X-Worker-Api-Key comparison
    /// (also permits authenticated Admin JWT callers).
    /// </summary>
    [AttributeUsage(AttributeTargets.Class | AttributeTargets.Method)]
    public class WorkerApiKeyAttribute : Attribute, IAsyncActionFilter
    {
        public const string HeaderName = "X-Worker-Api-Key";

        public async Task OnActionExecutionAsync(ActionExecutingContext context, ActionExecutionDelegate next)
        {
            // Allow already authenticated Admin JWT users
            if (context.HttpContext.User?.Identity?.IsAuthenticated == true &&
                context.HttpContext.User.IsInRole("Admin"))
            {
                await next();
                return;
            }

            var config = context.HttpContext.RequestServices.GetRequiredService<IConfiguration>();
            var expectedKey = config["Security:WorkerApiKey"] ?? "sam3-internal-worker-key-dev";

            if (!context.HttpContext.Request.Headers.TryGetValue(HeaderName, out var providedValues))
            {
                context.Result = new UnauthorizedObjectResult(new
                {
                    title = "Worker API Key Missing",
                    status = 401,
                    detail = $"Header '{HeaderName}' is required for ML worker endpoints."
                });
                return;
            }

            var provided = providedValues.ToString();
            var expectedBytes = Encoding.UTF8.GetBytes(expectedKey);
            var providedBytes = Encoding.UTF8.GetBytes(provided);

            if (expectedBytes.Length != providedBytes.Length ||
                !CryptographicOperations.FixedTimeEquals(expectedBytes, providedBytes))
            {
                context.Result = new UnauthorizedObjectResult(new
                {
                    title = "Invalid Worker API Key",
                    status = 401,
                    detail = "The provided ML worker API key is invalid."
                });
                return;
            }

            await next();
        }
    }
}
