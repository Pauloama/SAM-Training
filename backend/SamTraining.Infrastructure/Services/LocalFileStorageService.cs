using System;
using System.Collections.Generic;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Extensions.Configuration;
using SamTraining.Core.Interfaces;

namespace SamTraining.Infrastructure.Services
{
    public class LocalFileStorageService : IFileStorageService
    {
        private static readonly HashSet<string> AllowedExtensions = new(StringComparer.OrdinalIgnoreCase)
        {
            ".png", ".jpg", ".jpeg", ".webp"
        };

        private readonly string _storageBasePath;
        private readonly string _storagePrefixWithSeparator;

        public string StorageBasePath => _storageBasePath;

        public LocalFileStorageService(IConfiguration configuration)
        {
            var basePath = configuration["Storage:BasePath"] ?? Path.Combine(Directory.GetCurrentDirectory(), "storage");
            _storageBasePath = Path.GetFullPath(basePath).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
            _storagePrefixWithSeparator = _storageBasePath + Path.DirectorySeparatorChar;

            // Ensure subdirectories exist
            Directory.CreateDirectory(Path.Combine(_storageBasePath, "uploads"));
            Directory.CreateDirectory(Path.Combine(_storageBasePath, "masks"));
            Directory.CreateDirectory(Path.Combine(_storageBasePath, "checkpoints"));
            Directory.CreateDirectory(Path.Combine(_storageBasePath, "exports"));
        }

        public async Task<string> SaveImageAsync(Stream stream, string originalFileName, string contentType, CancellationToken cancellationToken = default)
        {
            var ext = Path.GetExtension(Path.GetFileName(originalFileName ?? string.Empty));
            if (string.IsNullOrWhiteSpace(ext) || !AllowedExtensions.Contains(ext))
            {
                ext = contentType?.ToLowerInvariant() switch
                {
                    "image/png" => ".png",
                    "image/webp" => ".webp",
                    _ => ".jpg"
                };
            }

            var uniqueFileName = $"{Guid.NewGuid():N}{ext.ToLowerInvariant()}";
            var subDir = Path.Combine("uploads", DateTime.UtcNow.ToString("yyyyMMdd"));
            var fullDir = Path.Combine(_storageBasePath, subDir);
            Directory.CreateDirectory(fullDir);

            var fullPath = Path.Combine(fullDir, uniqueFileName);
            await using (var fileStream = new FileStream(fullPath, FileMode.Create, FileAccess.Write, FileShare.None, 8192, true))
            {
                await stream.CopyToAsync(fileStream, cancellationToken);
            }

            return Path.Combine(subDir, uniqueFileName).Replace('\\', '/');
        }

        public async Task<string> SaveMaskAsync(byte[] maskBytes, string baseFileName, CancellationToken cancellationToken = default)
        {
            var safeBase = Path.GetFileNameWithoutExtension(Path.GetFileName(baseFileName ?? "mask"));
            var uniqueFileName = $"{safeBase}_mask_{Guid.NewGuid():N}.png";
            var subDir = Path.Combine("masks", DateTime.UtcNow.ToString("yyyyMMdd"));
            var fullDir = Path.Combine(_storageBasePath, subDir);
            Directory.CreateDirectory(fullDir);

            var fullPath = Path.Combine(fullDir, uniqueFileName);
            await File.WriteAllBytesAsync(fullPath, maskBytes, cancellationToken);

            return Path.Combine(subDir, uniqueFileName).Replace('\\', '/');
        }

        public Task<Stream?> GetFileStreamAsync(string relativePath, CancellationToken cancellationToken = default)
        {
            string fullPath;
            try
            {
                fullPath = GetPhysicalPath(relativePath);
            }
            catch (UnauthorizedAccessException)
            {
                return Task.FromResult<Stream?>(null);
            }

            if (!File.Exists(fullPath))
            {
                return Task.FromResult<Stream?>(null);
            }

            Stream stream = new FileStream(fullPath, FileMode.Open, FileAccess.Read, FileShare.Read);
            return Task.FromResult<Stream?>(stream);
        }

        public Task DeleteFileAsync(string relativePath, CancellationToken cancellationToken = default)
        {
            var fullPath = GetPhysicalPath(relativePath);
            if (File.Exists(fullPath))
            {
                File.Delete(fullPath);
            }
            return Task.CompletedTask;
        }

        public string GetPhysicalPath(string relativePath)
        {
            if (string.IsNullOrWhiteSpace(relativePath))
            {
                throw new UnauthorizedAccessException("File path cannot be empty.");
            }

            // Reject null bytes and absolute root paths immediately
            if (relativePath.Contains('\0'))
            {
                throw new UnauthorizedAccessException("Invalid characters in file path.");
            }

            var cleaned = relativePath
                .Replace('/', Path.DirectorySeparatorChar)
                .Replace('\\', Path.DirectorySeparatorChar)
                .TrimStart(Path.DirectorySeparatorChar);

            var combined = Path.GetFullPath(Path.Combine(_storageBasePath, cleaned));

            // Strict Path Traversal guard: resolved path MUST stay inside _storageBasePath
            var comparison = OperatingSystem.IsWindows()
                ? StringComparison.OrdinalIgnoreCase
                : StringComparison.Ordinal;

            if (!combined.Equals(_storageBasePath, comparison) &&
                !combined.StartsWith(_storagePrefixWithSeparator, comparison))
            {
                throw new UnauthorizedAccessException("Access outside storage root is forbidden (Path Traversal blocked).");
            }

            return combined;
        }

        public string GetPublicUrl(string relativePath)
        {
            var normalized = relativePath.Replace('\\', '/').TrimStart('/');
            return $"/api/images/raw/{normalized}";
        }
    }
}
