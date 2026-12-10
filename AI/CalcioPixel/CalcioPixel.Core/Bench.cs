using System.Numerics;
using static CalcioPixel.Core.Pitch;

namespace CalcioPixel.Core;

/// <summary>
/// A substitution after the stretcher: a player gets up off the bench, trots to the touchline, does a
/// quick warm-up (a few jumps), and runs on in place of the injured man. Like a real substitution it
/// happens while play is stopped: the free kick waits (a few seconds) and the camera watches.
/// </summary>
public sealed class SubstitutionGag : Gag
{
    public enum Stage { StandUp, ToLine, WarmUp, RunOn }
    public Stage Now { get; private set; }
    public readonly Player Player;
    public readonly Walker W;
    private float _stageTime;
    public const float StandUpTime = 0.6f, WarmUpTime = 1.6f, TrotSpeed = 3.5f, RunOnSpeed = 7.5f;

    public SubstitutionGag(Player p, Vector2 seat)
    {
        Player = p;
        W = new Walker(seat) { Facing = new Vector2(1f, 0f) };
    }

    public override bool Blocking => true;
    public override Vector2 Focus => W.Pos;
    /// <summary>Jumping up and down on the touchline.</summary>
    public bool WarmingUp => Now == Stage.WarmUp;

    protected override void Update(Match m, float dt)
    {
        _stageTime += dt;
        W.Moving = false;
        switch (Now)
        {
            case Stage.StandUp:
                if (_stageTime > StandUpTime) Next(Stage.ToLine);
                break;
            case Stage.ToLine:
                if (W.MoveTo(new Vector2(-HalfWidth - 1.2f, W.Pos.Y), TrotSpeed, dt)) Next(Stage.WarmUp);
                break;
            case Stage.WarmUp:
                W.Facing = new Vector2(1f, 0f);
                if (_stageTime > WarmUpTime) Next(Stage.RunOn);
                break;
            case Stage.RunOn:
            {
                // On towards his place in the team, and he is in as soon as he is on the pitch.
                Vector2 to = new(-HalfWidth + 3f, Math.Clamp(W.Pos.Y, -HalfLength + 3f, HalfLength - 3f));
                if (W.MoveTo(to, RunOnSpeed, dt) || W.Pos.X > -HalfWidth + 1f)
                {
                    m.BringOn(Player, W.Pos, W.Facing);
                    Done = true;
                }
                break;
            }
        }
    }

    private void Next(Stage s) { Now = s; _stageTime = 0f; }

    public override void Sprites(List<Sprite> into) =>
        into.Add(new Sprite(W.Pos, W.Facing, W.FrameWalk, RenderLayout.ActorChaser, Team: Player.Team.Id,
            Number: Player.Number, Stage: Now == Stage.WarmUp ? RenderLayout.StageWarmUp : RenderLayout.StageSubWalk));
}

public sealed partial class Match
{
    /// <summary>Substitutes each side has on the bench (injuries only).</summary>
    public const int MaxSubs = 3;

    /// <summary>The middle of a team's bench: on the left, past the coach, level with its own half.</summary>
    public static Vector2 BenchCentre(Team t) => new(-HalfWidth - 4.4f, MathF.Sign(t.OwnGoal.Y) * 15f);

    /// <summary>After the stretcher: a sub warms up and comes on, while there are any left.</summary>
    private void StartSubstitution(Player injured)
    {
        var team = injured.Team;
        if (Training || team.SubsUsed >= MaxSubs || Phase == MatchPhase.FullTime) return;
        int seat = team.SubsUsed++;
        injured.Number = 12 + seat;   // the subs wear 12, 13, 14
        injured.Trait = Trait.None;
        injured.Yellows = 0;
        injured.Hurt = 0f;
        injured.Stun = injured.NoTouch = 0f;
        Vector2 c = BenchCentre(team);
        _gags.Add(new SubstitutionGag(injured, c + new Vector2(0f, (seat - 1) * 1.6f)));
    }

    /// <summary>The substitute steps onto the pitch: back in the team, in the injured man's slot.</summary>
    internal void BringOn(Player p, Vector2 pos, Vector2 facing)
    {
        p.Pos = pos;
        p.Vel = Vector2.Zero;
        p.Facing = facing;
        p.SetState(PlayerState.Normal);
        p.InHole = false;
        p.Team.BringBack(p);
    }
}
