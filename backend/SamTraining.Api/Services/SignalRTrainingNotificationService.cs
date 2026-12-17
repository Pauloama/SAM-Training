using System;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.SignalR;
using SamTraining.Api.Hubs;
using SamTraining.Core.Interfaces;

namespace SamTraining.Api.Services
{
    public class SignalRTrainingNotificationService : ITrainingNotificationService
    {
        private readonly IHubContext<TrainingHub> _hubContext;

        public SignalRTrainingNotificationService(IHubContext<TrainingHub> hubContext)
        {
            _hubContext = hubContext;
        }

        public async Task NotifyJobUpdatedAsync(Guid jobId, object payload, CancellationToken cancellationToken = default)
        {
            await _hubContext.Clients.All.SendAsync("TrainingJobUpdated", payload, cancellationToken);
            await _hubContext.Clients.Group($"job:{jobId}").SendAsync("JobProgress", payload, cancellationToken);
        }
    }
}
