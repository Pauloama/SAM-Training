using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SamTraining.Api.Security;
using SamTraining.Core.DTOs;

namespace SamTraining.Api.Controllers
{
    [ApiController]
    [Route("api/[controller]")]
    public class AuthController : ControllerBase
    {
        private readonly IJwtTokenService _jwtTokenService;

        public AuthController(IJwtTokenService jwtTokenService)
        {
            _jwtTokenService = jwtTokenService;
        }

        [HttpPost("login")]
        [AllowAnonymous]
        public ActionResult<LoginResponse> Login([FromBody] LoginRequest request)
        {
            if (!_jwtTokenService.ValidateCredentials(request.Username, request.Password, out var role))
            {
                return Unauthorized(new { message = "Invalid username or password." });
            }

            var response = _jwtTokenService.GenerateToken(request.Username, role);
            return Ok(response);
        }

        [HttpGet("me")]
        [Authorize]
        public ActionResult GetCurrentUser()
        {
            return Ok(new
            {
                username = User.Identity?.Name ?? User.FindFirstValue(ClaimTypes.Name) ?? "unknown",
                role = User.FindFirstValue(ClaimTypes.Role) ?? "Analyst",
                authenticated = User.Identity?.IsAuthenticated ?? false
            });
        }
    }
}
