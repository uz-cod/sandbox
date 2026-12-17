using System.Text;
using RoboLuki.Robot;
using RoboLuki.Storage;
using Xunit;

namespace RoboLuki.Tests;

public class RobotProtocolTests
{
    [Fact]
    public void ExtractFrames_SplitsFramesAndKeepsIncompleteTail()
    {
        var buf = new StringBuilder("xx{1_ok}{Heartbeat}{2_4");
        var frames = RobotProtocol.ExtractFrames(buf);
        Assert.Equal(["{1_ok}", "{Heartbeat}"], frames);
        Assert.Equal("{2_4", buf.ToString());

        buf.Append("2}");
        Assert.Equal(["{2_42}"], RobotProtocol.ExtractFrames(buf));
        Assert.Equal(0, buf.Length);
    }

    [Theory]
    [InlineData("{12_ok}", "12", "ok")]
    [InlineData("{7_true}", "7", "true")]
    [InlineData("{3_157}", "3", "157")]
    [InlineData("{ok}", null, "ok")]
    public void ParseReply_ReadsIdAndValue(string frame, string? id, string value)
    {
        var r = RobotProtocol.ParseReply(frame);
        Assert.NotNull(r);
        Assert.Equal(id, r.Id);
        Assert.Equal(value, r.Value);
    }

    [Theory]
    [InlineData("{Heartbeat}")]
    [InlineData("{f}")]
    [InlineData("{\"N\":3}")]
    public void ParseReply_IgnoresNonReplies(string frame) => Assert.Null(RobotProtocol.ParseReply(frame));

    [Fact]
    public void Serialize_PutsHAsStringAndNumbersAsNumbers()
    {
        var json = RobotProtocol.Serialize(new Dictionary<string, int> { ["N"] = 3, ["D1"] = 3, ["D2"] = 120 }, "15");
        Assert.Equal("{\"H\":\"15\",\"N\":3,\"D1\":3,\"D2\":120}", json);
    }

    [Theory]
    [InlineData(3, "WithId")]
    [InlineData(100, "PlainOk")]
    [InlineData(102, "None")]
    public void ExpectedReply_MatchesFirmware(int n, string kind) => Assert.Equal(kind, RobotProtocol.ExpectedReply(n).ToString());

    [Theory]
    [InlineData("p-abc123", true)]
    [InlineData("../profilo", false)]
    [InlineData("A", false)]
    [InlineData("", false)]
    public void ProjectIds_AreValidated(string id, bool ok) => Assert.Equal(ok, DataStore.IsValidId(id));
}
