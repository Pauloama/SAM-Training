using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using SamTraining.Core.DTOs;
using SamTraining.Core.Entities;
using SamTraining.Core.Interfaces;
using SamTraining.Infrastructure.Data;

namespace SamTraining.Infrastructure.Repositories
{
    public class CategoryRepository : Repository<Category>, ICategoryRepository
    {
        public CategoryRepository(SamTrainingDbContext context) : base(context)
        {
        }

        public async Task<Category?> GetByNameAsync(string name, CancellationToken cancellationToken = default)
        {
            var normalized = name.Trim().ToLower();
            return await _dbSet
                .FirstOrDefaultAsync(c => c.Name.ToLower() == normalized, cancellationToken);
        }

        public async Task<IReadOnlyList<CategoryResponse>> GetWithImageCountsAsync(CancellationToken cancellationToken = default)
        {
            // SQL projection avoids loading all DatasetImage rows into memory just to count them
            return await _dbSet
                .AsNoTracking()
                .OrderBy(c => c.Name)
                .Select(c => new CategoryResponse
                {
                    Id = c.Id,
                    Name = c.Name,
                    Code = c.Code,
                    Description = c.Description,
                    ColorHex = c.ColorHex,
                    IconName = c.IconName,
                    ImageCount = c.Images.Count(),
                    CreatedAtUtc = c.CreatedAtUtc
                })
                .ToListAsync(cancellationToken);
        }
    }
}
