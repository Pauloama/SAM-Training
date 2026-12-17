using System.Threading.Tasks;
using Microsoft.AspNetCore.SignalR;

namespace SamTraining.Api.Hubs
{
    public class TrainingHub : Hub
    {
        public async Task SubscribeToJob(string jobId)
        {
            await Groups.AddToGroupAsync(Context.ConnectionId, $"job:{jobId}");
        }

        public async Task UnsubscribeFromJob(string jobId)
        {
            await Groups.RemoveFromGroupAsync(Context.ConnectionId, $"job:{jobId}");
        }
    }
}
