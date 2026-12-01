using System;
using System.Collections.Generic;
using System.Security.Claims;
using System.Text;
using Microsoft.Extensions.Configuration;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;
using SamTraining.Core.DTOs;

namespace SamTraining.Api.Security
{
    public interface IJwtTokenService
    {
        LoginResponse GenerateToken(string username, string role);
        bool ValidateCredentials(string username, string password, out string role);
    }

    public class JwtTokenService : IJwtTokenService
    {
        private readonly IConfiguration _configuration;

        public JwtTokenService(IConfiguration configuration)
        {
            _configuration = configuration;
        }

        public bool ValidateCredentials(string username, string password, out string role)
        {
            role = string.Empty;
            var adminUser = _configuration["Security:AdminUsername"] ?? "admin";
            var adminPass = _configuration["Security:AdminPassword"] ?? "FintechSam3!";
            var analystUser = _configuration["Security:AnalystUsername"] ?? "analyst";
            var analystPass = _configuration["Security:AnalystPassword"] ?? "AnalystSam3!";

            if (string.Equals(username, adminUser, StringComparison.OrdinalIgnoreCase) && password == adminPass)
            {
                role = "Admin";
                return true;
            }

            if (string.Equals(username, analystUser, StringComparison.OrdinalIgnoreCase) && password == analystPass)
            {
                role = "Analyst";
                return true;
            }

            return false;
        }

        public LoginResponse GenerateToken(string username, string role)
        {
            var secret = _configuration["Security:JwtSecret"] ?? "Sam3FintechSuperSecretJwtSigningKey_ChangeInProduction_2026!";
            var issuer = _configuration["Security:JwtIssuer"] ?? "SamTraining.Api";
            var audience = _configuration["Security:JwtAudience"] ?? "SamTraining.Clients";
            var expiryHours = int.TryParse(_configuration["Security:JwtExpiryHours"], out var h) ? h : 12;

            var key = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(secret));
            var creds = new SigningCredentials(key, SecurityAlgorithms.HmacSha256);
            var expiresAt = DateTime.UtcNow.AddHours(expiryHours);

            var claims = new Dictionary<string, object>
            {
                [ClaimTypes.Name] = username,
                [ClaimTypes.Role] = role,
                [JwtRegisteredClaimNames.Sub] = username,
                [JwtRegisteredClaimNames.Jti] = Guid.NewGuid().ToString()
            };

            var descriptor = new SecurityTokenDescriptor
            {
                Issuer = issuer,
                Audience = audience,
                Claims = claims,
                Expires = expiresAt,
                SigningCredentials = creds
            };

            var handler = new JsonWebTokenHandler();
            var token = handler.CreateToken(descriptor);

            return new LoginResponse
            {
                AccessToken = token,
                TokenType = "Bearer",
                ExpiresAtUtc = expiresAt,
                Username = username,
                Role = role
            };
        }
    }
}
