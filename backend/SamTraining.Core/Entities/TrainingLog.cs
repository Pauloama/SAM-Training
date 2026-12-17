using System;

namespace SamTraining.Core.Entities
{
    public class TrainingLog : BaseEntity
    {
        public Guid TrainingJobId { get; set; }
        public TrainingJob? TrainingJob { get; set; }

        public int Epoch { get; set; }
        public string Level { get; set; } = "INFO";
        public string Message { get; set; } = string.Empty;
        public DateTime TimestampUtc { get; set; } = DateTime.UtcNow;
    }
}
