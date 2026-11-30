namespace SahulatAI.Infrastructure.ML;

public static class FashionClipFusion
{
    public static string? CombineText(string? query, string? transcript)
    {
        var text = string.Join(" ", new[] { query?.Trim(), transcript?.Trim() }
            .Where(value => !string.IsNullOrEmpty(value)));
        if (text.Length > 500) throw new ArgumentException("Combined text exceeds 500 characters.");
        return text.Length == 0 ? null : text;
    }

    public static FashionClipEmbedding Fuse(FashionClipEmbedding? text, FashionClipEmbedding? image)
    {
        if (text is null && image is null) throw new ArgumentException("At least one embedding is required.");
        if (text is null) return image!;
        if (image is null) return text;
        if (text.Model != image.Model || text.EmbeddingVersion != image.EmbeddingVersion ||
            text.Dimension != 512 || image.Dimension != 512 ||
            text.Values.Length != 512 || image.Values.Length != 512)
            throw new MlInferenceException("FashionCLIP embedding identities do not match.");
        var values = text.Values.Zip(image.Values, (a, b) => a + b).ToArray();
        var norm = Math.Sqrt(values.Sum(value => (double)value * value));
        if (!double.IsFinite(norm) || norm < 1e-12)
            throw new ArgumentException("Inputs cannot produce a fused direction.");
        for (var i = 0; i < values.Length; i++) values[i] = (float)(values[i] / norm);
        return text with { Values = values };
    }
}
