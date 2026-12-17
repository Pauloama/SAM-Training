using System;
using System.Buffers.Binary;
using System.IO;

namespace SamTraining.Infrastructure.Services
{
    public readonly record struct ValidatedImageInfo(
        string Format,
        string CanonicalExtension,
        string CanonicalContentType,
        int Width,
        int Height);

    /// <summary>
    /// Validates raster images (PNG, JPEG, WebP) by inspecting magic bytes and extracts real image dimensions.
    /// Rejects SVG, executables, scripts, and spoofed extensions.
    /// </summary>
    public static class ImageValidationHelper
    {
        public static bool TryValidateAndReadDimensions(byte[] data, out ValidatedImageInfo info, out string error)
        {
            info = default;
            error = string.Empty;

            if (data == null || data.Length < 12)
            {
                error = "File is empty or too small to be a valid image.";
                return false;
            }

            // 1. PNG: 89 50 4E 47 0D 0A 1A 0A, IHDR width/height at offset 16..24 (big-endian)
            if (data.Length >= 24 &&
                data[0] == 0x89 && data[1] == 0x50 && data[2] == 0x4E && data[3] == 0x47 &&
                data[4] == 0x0D && data[5] == 0x0A && data[6] == 0x1A && data[7] == 0x0A)
            {
                int width = BinaryPrimitives.ReadInt32BigEndian(data.AsSpan(16, 4));
                int height = BinaryPrimitives.ReadInt32BigEndian(data.AsSpan(20, 4));
                if (width <= 0 || height <= 0 || width > 20000 || height > 20000)
                {
                    error = "Invalid PNG image dimensions.";
                    return false;
                }

                info = new ValidatedImageInfo("PNG", ".png", "image/png", width, height);
                return true;
            }

            // 2. JPEG: FF D8 FF ... scan SOF0..SOF3 markers for real width/height
            if (data[0] == 0xFF && data[1] == 0xD8 && data[2] == 0xFF)
            {
                if (TryReadJpegDimensions(data, out int width, out int height))
                {
                    info = new ValidatedImageInfo("JPEG", ".jpg", "image/jpeg", width, height);
                    return true;
                }

                info = new ValidatedImageInfo("JPEG", ".jpg", "image/jpeg", 0, 0);
                return true;
            }

            // 3. WebP: "RIFF" + 4 bytes size + "WEBP"
            if (data.Length >= 30 &&
                data[0] == 'R' && data[1] == 'I' && data[2] == 'F' && data[3] == 'F' &&
                data[8] == 'W' && data[9] == 'E' && data[10] == 'B' && data[11] == 'P')
            {
                TryReadWebPDimensions(data, out int width, out int height);
                info = new ValidatedImageInfo("WEBP", ".webp", "image/webp", width, height);
                return true;
            }

            error = "Unsupported or invalid image format. Only valid PNG, JPEG, and WebP raster images are accepted (SVG and non-image payloads are rejected).";
            return false;
        }

        private static bool TryReadJpegDimensions(byte[] data, out int width, out int height)
        {
            width = 0;
            height = 0;
            int offset = 2;
            while (offset + 4 < data.Length)
            {
                if (data[offset] != 0xFF) break;
                while (offset < data.Length && data[offset] == 0xFF) offset++;
                if (offset >= data.Length) break;

                byte marker = data[offset++];
                if (marker == 0xD9 || marker == 0xDA) break; // EOI / SOS

                if (offset + 2 > data.Length) break;
                int segmentLength = (data[offset] << 8) | data[offset + 1];
                if (segmentLength < 2 || offset + segmentLength > data.Length) break;

                // SOF0, SOF1, SOF2, SOF3
                if ((marker >= 0xC0 && marker <= 0xC3) || (marker >= 0xC5 && marker <= 0xC7))
                {
                    if (offset + 7 <= data.Length)
                    {
                        height = (data[offset + 3] << 8) | data[offset + 4];
                        width = (data[offset + 5] << 8) | data[offset + 6];
                        return width > 0 && height > 0;
                    }
                }

                offset += segmentLength;
            }

            return false;
        }

        private static void TryReadWebPDimensions(byte[] data, out int width, out int height)
        {
            width = 0;
            height = 0;
            // VP8X extended format
            if (data[12] == 'V' && data[13] == 'P' && data[14] == '8' && data[15] == 'X' && data.Length >= 30)
            {
                width = 1 + (data[24] | (data[25] << 8) | (data[26] << 16));
                height = 1 + (data[27] | (data[28] << 8) | (data[29] << 16));
            }
            // VP8L lossless
            else if (data[12] == 'V' && data[13] == 'P' && data[14] == '8' && data[15] == 'L' && data.Length >= 25)
            {
                uint bits = BinaryPrimitives.ReadUInt32LittleEndian(data.AsSpan(21, 4));
                width = (int)(bits & 0x3FFF) + 1;
                height = (int)((bits >> 14) & 0x3FFF) + 1;
            }
            // VP8 lossy
            else if (data[12] == 'V' && data[13] == 'P' && data[14] == '8' && data[15] == ' ' && data.Length >= 30)
            {
                width = BinaryPrimitives.ReadUInt16LittleEndian(data.AsSpan(26, 2)) & 0x3FFF;
                height = BinaryPrimitives.ReadUInt16LittleEndian(data.AsSpan(28, 2)) & 0x3FFF;
            }
        }
    }
}
