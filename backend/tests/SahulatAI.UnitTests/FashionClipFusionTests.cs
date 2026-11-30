using SahulatAI.Infrastructure.ML;

namespace SahulatAI.UnitTests;

public sealed class FashionClipFusionTests
{
    private static FashionClipEmbedding Unit(int axis)
    {
        var values = new float[512];
        values[axis] = 1;
        return new("fashionclip", "v1", 512, values);
    }

    [Fact]
    public void SingleModalityIsUsedAsIs()
    {
        var embedding = Unit(0);
        Assert.Same(embedding, FashionClipFusion.Fuse(embedding, null));
        Assert.Same(embedding, FashionClipFusion.Fuse(null, embedding));
    }

    [Fact]
    public void TwoModalitiesHaveEqualWeightAndUnitNorm()
    {
        var fused = FashionClipFusion.Fuse(Unit(0), Unit(1));
        Assert.Equal(1 / Math.Sqrt(2), fused.Values[0], 6);
        Assert.Equal(fused.Values[0], fused.Values[1]);
        Assert.Equal(1, fused.Values.Sum(value => (double)value * value), 6);
    }

    [Fact]
    public void MissingOrOppositeVectorsAreRejected()
    {
        Assert.Throws<ArgumentException>(() => FashionClipFusion.Fuse(null, null));
        var opposite = Unit(0);
        opposite.Values[0] = -1;
        Assert.Throws<ArgumentException>(() => FashionClipFusion.Fuse(Unit(0), opposite));
    }

    [Fact]
    public void CombinedTextPreservesBothInputsAndEnforcesEmbeddingLimit()
    {
        Assert.Equal("blue kurta", FashionClipFusion.CombineText(" blue ", " kurta "));
        Assert.Null(FashionClipFusion.CombineText(null, " "));
        Assert.Equal(500, FashionClipFusion.CombineText(new string('a', 200), new string('b', 299))!.Length);
        Assert.Throws<ArgumentException>(() => FashionClipFusion.CombineText(new string('a', 200), new string('b', 300)));
    }
}
