using System;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Diagnostics.HealthChecks;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Diagnostics.HealthChecks;
using Microsoft.IdentityModel.Tokens;
using SamTraining.Api.HealthChecks;
using SamTraining.Api.Hubs;
using SamTraining.Api.Middleware;
using SamTraining.Api.Security;
using SamTraining.Api.Services;
using SamTraining.Core.Interfaces;
using SamTraining.Infrastructure;
using SamTraining.Infrastructure.Data;

var builder = WebApplication.CreateBuilder(args);

// 1. Infrastructure (PostgreSQL / SQLite DbContext, Repositories, Domain Services, HttpClient)
builder.Services.AddInfrastructure(builder.Configuration);

// 2. Real-time SignalR Hub & Notifications
builder.Services.AddSignalR();
builder.Services.AddSingleton<ITrainingNotificationService, SignalRTrainingNotificationService>();
builder.Services.AddSingleton<IJwtTokenService, JwtTokenService>();

// 3. JWT Authentication & Authorization
var jwtSecret = builder.Configuration["Security:JwtSecret"] ?? "Sam3FintechSuperSecretJwtSigningKey_ChangeInProduction_2026!";
var jwtIssuer = builder.Configuration["Security:JwtIssuer"] ?? "SamTraining.Api";
var jwtAudience = builder.Configuration["Security:JwtAudience"] ?? "SamTraining.Clients";

builder.Services
    .AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(options =>
    {
        options.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true,
            ValidateAudience = true,
            ValidateLifetime = true,
            ValidateIssuerSigningKey = true,
            ValidIssuer = jwtIssuer,
            ValidAudience = jwtAudience,
            IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtSecret)),
            ClockSkew = TimeSpan.FromMinutes(1)
        };

        // Allow SignalR WebSocket handshake to pass JWT via query string
        options.Events = new JwtBearerEvents
        {
            OnMessageReceived = context =>
            {
                var accessToken = context.Request.Query["access_token"];
                var path = context.HttpContext.Request.Path;
                if (!string.IsNullOrEmpty(accessToken) && path.StartsWithSegments("/hubs"))
                {
                    context.Token = accessToken;
                }
                return Task.CompletedTask;
            }
        };
    });

builder.Services.AddAuthorization();

// 4. Controllers with JSON serialization settings
builder.Services.AddControllers()
    .AddJsonOptions(options =>
    {
        options.JsonSerializerOptions.Converters.Add(new JsonStringEnumConverter());
        options.JsonSerializerOptions.DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull;
        options.JsonSerializerOptions.PropertyNamingPolicy = JsonNamingPolicy.CamelCase;
    });

// 5. Restricted CORS (configurable origins + AllowCredentials for SignalR)
var allowedOrigins = builder.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>()
    ?? new[] { "http://localhost:5173", "http://localhost:3000", "http://localhost:8081", "http://127.0.0.1:5173" };

builder.Services.AddCors(options =>
{
    options.AddPolicy("FintechClients", policy =>
    {
        policy.WithOrigins(allowedOrigins)
              .AllowAnyMethod()
              .AllowAnyHeader()
              .AllowCredentials();
    });
});

// 6. Health Checks (Database + FastAPI ML Engine)
builder.Services.AddHealthChecks()
    .AddDbContextCheck<SamTrainingDbContext>("database")
    .AddCheck<MlEngineHealthCheck>("ml_engine");

// 7. Swagger / OpenAPI
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen();

var app = builder.Build();

// 8. Database Initialization / Migrations on Startup
using (var scope = app.Services.CreateScope())
{
    var services = scope.ServiceProvider;
    var logger = services.GetRequiredService<ILogger<Program>>();
    try
    {
        var db = services.GetRequiredService<SamTrainingDbContext>();
        var isPostgres = db.Database.ProviderName?.Contains("Npgsql", StringComparison.OrdinalIgnoreCase) == true;
        if (isPostgres && db.Database.GetMigrations().Any())
        {
            await db.Database.MigrateAsync();
            logger.LogInformation("PostgreSQL EF Core migrations applied successfully.");
        }
        else
        {
            await db.Database.EnsureCreatedAsync();
            logger.LogInformation("Database initialized and verified successfully ({Provider}).", db.Database.ProviderName);
        }
    }
    catch (Exception ex)
    {
        logger.LogWarning(ex, "Could not automatically connect or initialize database on startup.");
    }
}

// 9. HTTP Pipeline
app.UseMiddleware<GlobalExceptionMiddleware>();
app.UseCors("FintechClients");

app.UseSwagger();
app.UseSwaggerUI(c =>
{
    c.SwaggerEndpoint("/swagger/v1/swagger.json", "SAM 3 Fine-Tuning API v1");
    c.RoutePrefix = "swagger";
});

app.UseAuthentication();
app.UseAuthorization();

app.MapControllers();
app.MapHub<TrainingHub>("/hubs/training");

app.MapHealthChecks("/health", new HealthCheckOptions
{
    ResponseWriter = async (context, report) =>
    {
        context.Response.ContentType = "application/json";
        var payload = new
        {
            status = report.Status.ToString(),
            timestampUtc = DateTime.UtcNow,
            checks = report.Entries.Select(e => new
            {
                name = e.Key,
                status = e.Value.Status.ToString(),
                description = e.Value.Description,
                durationMs = Math.Round(e.Value.Duration.TotalMilliseconds, 2)
            })
        };
        await context.Response.WriteAsync(JsonSerializer.Serialize(payload, new JsonSerializerOptions
        {
            PropertyNamingPolicy = JsonNamingPolicy.CamelCase
        }));
    }
});

app.Run();

public partial class Program { }
