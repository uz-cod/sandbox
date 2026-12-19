# UZ Soccer

A top-down football game in the spirit of the old 8/16-bit arcade and home-computer classics (wide
view, players a few pixels tall, one-button control, **aftertouch** on shots), written in **C# / .NET 10**
and running in the browser through **Blazor WebAssembly**. Simple on purpose: a game for people who
remember those days, and for kids who never played games this simple.

Teams, graphics, font, sounds and names are all original (REDS v BLUES, made-up teams); the sound is
synthesised at run time with WebAudio. The UI speaks **Italian, English and Spanish**.

**Play online:** https://uz-cod.github.io/sandbox/calcio-pixel/ (GitHub Pages)

```
dotnet run --project CalcioPixel.Web      # then open the URL it prints (usually http://localhost:5000)
dotnet test                               # 58 tests: physics, rules, fouls, controls, options, CPU v CPU matches
dotnet publish CalcioPixel.Web -c Release -o out   # static site in out/wwwroot
```

You need the .NET 10 SDK. On Ubuntu 24.04 `sudo apt install dotnet-sdk-10.0` is enough; the
WebAssembly runtime pack comes from NuGet on the first restore, no `wasm-tools` workload needed
(no AOT). The `publish` output is a static site, so any hosting works (GitHub Pages, Netlify, a
bucket). `index.html` uses `<base href="./">`, so it also works under a sub-folder.

The folders, namespaces and the `/calcio-pixel/` URL keep the project's working name, so existing
links keep working; the game itself is called UZ Soccer everywhere the player can see.

## Deploy

**Working rule:** commits stay local and are pushed only when Davide says "pusha". Each push takes
the commits to the work branch and to `main` (fast-forward), so the workflow below publishes the new
version straight away.

`.github/workflows/pages.yml` publishes on every push to `main` that touches `AI/CalcioPixel/**`,
`AI/lecco-3d/dist/**`, `.github/pages/**` or the workflow itself. GitHub Pages has one site per
repository and each deploy replaces it entirely, so the workflow always assembles everything:

| Path | Content |
|---|---|
| `/sandbox/` | redirect to `/sandbox/lecco-3d/` (`.github/pages/index.html`), keeps `?query` and `#hash` |
| `/sandbox/lecco-3d/` | Lecco 3D (`AI/lecco-3d/dist`) |
| `/sandbox/calcio-pixel/` | this game |

**Version.** Bottom right of the menu shows `V1.0.<revision>  <build date>`: the revision is the
number of commits touching `AI/CalcioPixel` (including those from before the move, in
`Games/CalcioPixel`), +1 with uncommitted changes. An MSBuild target in the Web csproj computes it
(`git rev-list --count`) and generates `BuildInfo.g.cs` in `obj/`; that is why the workflow checks
out the whole history (`fetch-depth: 0`). If the online number matches
`git log --oneline -- AI/CalcioPixel Games/CalcioPixel | wc -l`, you are playing the latest build.

The tests run before publishing: if they fail nothing is published. The precompressed `.br`/`.gz`
copies are removed, because Pages compresses by itself.

## Languages and saved settings

On the first visit the game opens a language page (ITALIANO / ENGLISH / ESPAÑOL) with the cursor
on the browser's language; the texts change as you move the cursor, and fire (or a second tap)
chooses. It can be changed later under OPTIONS.

The language and the options (weather, mishaps, match length, CPU level) are saved in
the browser's `localStorage` (`uzsoccer.settings`) and restored on the next visit
(`GameHost.SetLanguage` / `GameHost.SetOptions`). The league and the cup are saved too, after every
match and every choice (`uzsoccer.league`, `uzsoccer.cup`: one line each, `League.Serialize` /
`Cup.Serialize`, restored by `GameHost.SetSaves`; a bad or old save is ignored), with the roll of
honour in `uzsoccer.albo`. Nothing leaves the device.

C# only knows the language index (`RenderLayout.Language`); all texts live in
`wwwroot/js/i18n.js`, one table per language. The 3x5 pixel font has no accents, so texts are
written in plain capitals; `Ñ` and `¡` have glyphs of their own. Adding a language means adding a
table there and raising `Game.LanguageCount`.

## Controls

| | Keyboard | Gamepad |
|---|---|---|
| Move (8 directions) | arrows or WASD | stick or d-pad |
| Fire | Space, left Shift, Enter, right Shift, numpad 0 | any face button |
| Pause / Menu | P / Esc | Start / Select |

Two players: P1 uses WASD + Space (or left Shift), P2 the arrows + Enter (or right Shift, numpad 0),
or two gamepads. With one player all of them work.

**Key test.** Many keyboards (laptops especially) cannot read some three-key combinations, e.g.
Down + Left + Space: the fire key simply never reaches the browser and it looks as if passing "does
not work". The pause screen (P) has a line showing live which directions and FIRE the game receives:
if holding a direction + fire does not light FIRE, it is the keyboard. Use another fire key (in
another area of the keyboard) or a gamepad.

* **With the ball**: a short tap (under 0.2 s) = pass to the team-mate in the stick's direction,
  keeper included (the back-pass when you retreat); if nobody is within ~53° of the stick it looks
  within ~75°, otherwise it kicks into space. Hold = shot, the longer the harder and higher (at
  0.65 s it goes by itself at full power).
* **Aftertouch**: for half a second after every kick the stick changes the ball. Sideways adds spin
  (the bending shot), back lifts it (chip), forward keeps it low. On a 25 m shot a sideways flick
  (~0.15 s) bends it about 5-6 m, holding it for the whole window 8-10 m: a proper banana round the
  keeper, short of a boomerang. Maximum spin turns the path at 1.1 rad/s (it was 1.2, then 0.85:
  too tame) and fades slowly, so the curve lasts the whole flight.
* **Shooting help**: an open-play shot with decent power (from 30% of full power, full help
  from 55%), within 38 m of goal and no more than ~53° off it, is pulled inside the posts and kept
  under the bar. With the stick the help is full (8 directions cannot aim finer), with a swipe it
  is partial (60%), since a swipe already aims freely. Soft shots, passes and clearances are left
  alone, aftertouch still bends the ball afterwards, and the keeper still has to be beaten.
* **Dribbling**: the ball sticks to the boot. When you turn it goes round your feet (a U-turn takes
  7-8 ticks, about 0.13 s) and while running it hops a few centimetres at every touch.
* **"Magnetic" control**: a ball passing close is trapped without having to run round it. Control
  radius: 1.4 m for the pass receiver, 1.3 m for the player you control, 1.0 m for the passer's
  team-mates, 0.8 m for opponents (0.7 m for everyone if the ball arrives at over 20 m/s relative to
  the player). The ball is then pulled to the feet in about a tenth of a second.
* **Assisted receiving**: after a pass, control goes to the receiver. While the stick stays as it
  was at the pass (or you let go), the receiver runs onto the ball's path by himself; move it
  elsewhere and you steer him.
* **Without the ball**: if the ball comes at you (even high), fire = volley or header in the stick's
  direction; within 6 m of the ball fire = slide tackle; further away fire = **switch player**, to
  the team-mate nearest the ball.
* **Showpiece finishes** (*colpi d'autore*): within 35 m of their goal, when a team-mate's pass or cross
  is coming to you, fire / swipe **while it is on its way** (the move is booked and waits until the
  ball gets there, however early you swiped; the player waits for it instead of trapping it) or
  within 0.45 s of an ordinary first touch. **While one is on, the ring at your feet flashes gold and
  white**: that is the moment to swipe.
  What he does depends on how the ball arrives:

  | ball arrives | move |
  |---|---|
  | at his feet (or after a first touch) | **first-time strike** |
  | along the ground, passing 1-3.5 m away | **sliding finish** |
  | at knee/waist height, passing 1-3.5 m away | **diving header** |
  | waist high from the side | **scissor kick** |
  | head high or above, over his shoulder (back to goal) | **bicycle kick** |
  | head high or above, otherwise | **towering header** |

  The strike goes where the swipe's line meets the goal line (inside the posts, a little scatter),
  hard and pitched for the move (headers bounce down); a line straight at the keeper is placed past
  him, and the keeper is 45% less likely to hold it; when he fails to, he gets a hand to it 30% of the
  time instead of 50% (simulated: about 80% of showpieces go in, the far bicycle and first-time 60%,
  against 26% for a plain shot from the same spots). Slow motion, an impact flash, a streak behind
  the ball and the crowd (no caption: the pose says it). Missed timing = an ordinary reception.
* **Slide tackles and fouls**: take the man before the ball (ball not within reach of the boot) and
  it is a foul; take the ball but from behind and the referee blows one time in three. A tackle from
  behind risks a card much more (yellow 45%, straight red 7%) than one from the side or front
  (yellow 15%). A second yellow is a red and the team plays a man down (never fewer than seven).
* **Free kick**: taken where the foul was. Within 32 m of goal there is a wall at 9.15 m (3 men, 4
  within 22 m). Tap = pass; hold within 35 m to shoot directly, and bend it round or dip it with
  aftertouch. The lift is worked out from the distance (`Match.FreeKickFlight`): the ball passes the
  wall above 2.45 m (the wall heads anything up to 2.3 m) and crosses the line 1.1-1.9 m high, under
  the crossbar; the power is the pace (18-28 m/s, eased close in so it can still dip). One placed more
  than 2.2 m from the middle of the goal is 40% harder for the keeper to hold. Simulated from 18-30 m:
  about 20-25% go in, at any power (the old fixed lift scored 0-4%: soft into the wall, hard over).
* **Penalty**: a foul in your own box. The stick picks the side (centred = middle, left or right =
  that post). Tap = low side-foot, hold = hard shot. The keeper chooses when you shoot: dive left,
  dive right or stay in the middle.
  **Saving one** (the CPU shoots and your keeper is in goal): hold left or right to dive that way,
  nothing (or up) to stay in the middle; on a phone a sideways swipe does the same. The choice is
  read until the kick, shown at the bottom ("< DIVE LEFT") and the keeper commits when the ball is
  struck: guess the side and he gets a hand to it most of the time.
* **Who you control** (arrow over the head and ring at the feet, yellow for P1, cyan for P2):
  1. whoever has the ball, takes a set piece or receives your pass, at once;
  2. otherwise the outfield player nearest to where the ball is going (landing point if it is in
     the air, where it slows down if it rolls), but only if at least 2.5 m nearer than the current
     one, not within half a second of the last switch, and never during a slide;
  3. **in defence** (they have the ball, or it is loose in your half after their touch) it is smarter
     and quicker: it aims 0.4 s ahead of the carrier, favours a player goal-side of the ball over
     one who would chase from behind (and one already running that way), switches **at once** when
     you lose the ball, then every 0.25 s with a 1.5 m edge; within 3.5 m of the ball it never takes
     control away (you are about to tackle);
  4. or when you ask with fire away from the ball (same choice as above).
* **Teammates without the ball get free** (`Support.cs`): every 0.45 s each outfielder of the team
  in possession tries a 5×4 grid of spots around his formation place and moves to the best one: a
  clear passing lane from the carrier, room from the nearest opponent, 7-28 m from the ball, not on
  top of a teammate, a little bonus for going forward. Keepers and set pieces keep the old positions.
  **When the ball is at the feet of the player you control** the attack speeds up: they rethink
  every 0.3 s, sprint into their runs (+12%), value getting forward twice as much and accept passes
  up to 34 m, and each has a role: the forward on the far side **runs in behind** (15 m ahead of you,
  towards the middle), the one on the ball's side **comes short** (9 m to his side, a step ahead: the
  easy pass), the **wingers bomb on** down the touchline (at least 10 m ahead of you), and the rest
  step up 4 m. **Within 40 m of goal they attack the box**, sprinting (+18%, faster than any
  defender): one forward to the near post, the other to the penalty spot, the far winger to the far
  post.
* **Crosses**: your pass from out wide in the last 36 m to a team-mate in the box goes in the air and
  arrives at his height (knee to over the head) just ahead of him: swipe while it comes for a volley,
  scissor kick, header or diving header.
* **Long ball from the back**: a hard shot from your own half (deeper than 45% of the pitch) does not
  fly off into nowhere: it becomes a high, soft long ball dropping 3 m in front of the team-mate up the
  pitch (12-60 m away) nearest to where you aimed and with the most room, and control jumps to him.
  Nobody there roughly in that direction (within ~70°) = an ordinary clearance.
* Keepers are CPU-controlled. The keeper predicts the path **without** spin: bending shots are the
  best way to beat him.

## On a phone (touch)

Controls designed for a phone held sideways (`wwwroot/js/touch.js`), active from the first touch:

* **Left thumb, floating joystick**: it appears wherever you put your finger on the left half of the
  screen; 8 directions in 45° sectors (diagonals as easy as the axes). Drag past the edge and the
  base follows.
* **Right thumb, gestures** (right half):
  * **tap** = like a short fire tap: pass towards the joystick, slide tackle, switch player;
  * **swipe** = shot in the swipe's **exact** direction (not just the stick's 8). Power is the better
    of speed (full at 1.8 short sides of the screen per second: a firm flick) and length (full at
    half a short side: a long swipe even if slow). The trail goes from yellow to red with power;
  * **curved swipe** = bending shot: the ball starts out wide and the spin brings it back in, like
    the finger did. Full spin when the curve bulges 18% of its length from the chord; under 4% it is
    ignored (a rotating thumb always draws a slight arc);
  * **without the ball** a swipe is a "fire" in its direction: slide tackle, volley or header, or a
    **showpiece finish** on a team-mate's ball near goal (see above);
  * set pieces work the same (penalty: the swipe picks the spot, even off target).
* **Menu**: tap the rows (on a setting row, left half = back, right half = forward). In a match
  there is a pause button at the top; in pause RESUME and MENU.
* The first touch asks for full screen and locks landscape where the browser allows (Android);
  held upright it shows "TURN YOUR PHONE". A short vibration on shots (Android).

**PC or phone, automatically.** On a PC the view is 384×288 (4:3, 48 m of pitch tall) at a whole
scale, crisp pixels, played with keyboard or gamepad. On a phone (touch screen with the short side
under 600 px) held sideways, during a match the view takes the screen's shape: 492 px wide, i.e. the
whole width of the pitch plus a metre of stand either side (no sideways scrolling, only up and
down), and the height in proportion (about 34-37 m), so the players come out about 40% bigger. The
menu keeps the 288 px height but takes the screen's width (no black bands, no help box: there is HOW TO PLAY); the radar goes top right (under the right thumb it would be
hidden) and the pause button top centre. The C# camera gets the view size through `GameHost.SetView`.

C# side: taps become the Fire bit for a few frames; a swipe goes through `GameHost.TouchSwipe` →
`Match.QueueSwipe(direction, power, curl)` and is used on the next tick (or dropped after 0.25 s if
the player is on the ground). With `?debug` in the URL the page exposes the last frame
(`globalThis.__calcio`) for automated browser tests.

## Modes and options

The main menu has six rows: **SINGLE MATCH** (PARTITA SECCA), **LEAGUE**, **TOURNAMENT**, **TRAINING**,
**OPTIONS** and **TELL US WHAT YOU THINK** (`Game.MainItems`). **HOW TO PLAY** is the fourth tab of
TRAINING (`Game.HowToPlayTab`): leaving it goes back to practice. The options page has weather,
mishaps, **MATCH LENGTH** (2, 3, 4, 6, 10 minutes; 3 by default), **CPU LEVEL** and language (the
endless pitch and vibration rows are gone: fewer menus; the phone always vibrates). **2 PLAYERS** is hidden for now: the code is all there, and
`Game.TwoPlayersEnabled = true` brings the row back (with its line in the keyboard help) (arrows + fire, or touch; in the options left/right changes
the value, Esc goes back). Options apply to matches and to training.

The last row opens the testers' feedback form (a Google Form, `FEEDBACK_URL` in `game.js`) in a new
tab. Browsers only allow a new tab from a user gesture, so it is opened inside the key press or on
the finger's release; from a gamepad the browser may block it. The questions are built by
`tools/feedback-form.gs`, a Google Apps Script run once from script.google.com.

* **How to play** (a TRAINING tab): a quick guided demo, about a minute and a half, in the menu language.
  Each scene stands still for 1.2 s (`Tutorial.Lead`) so the caption can be read, then plays, and
  stays on long enough to see how it ends. The players not in a scene stand still by the touchline.
  The banana shot (TIRO A GIRO / A BANANA) is exaggerated on purpose: twice the spin a player can
  put on (`Tutorial.BananaSpin`), starting well wide of the near post and bending into the far half
  of the goal (the starting direction is found by flying copies of the ball). That scene and the
  long ball leave a dotted trail behind the ball (`drawBallTrail` in `game.js`). Eight short scenes
  played by the real engine with scripted inputs: moving, passing, shooting, curling the ball,
  the long ball from the back, a showpiece finish (the flashing ring), the slide tackle and a
  penalty. Each scene shows its title and the keys or gestures for the device in use (keyboard and
  gamepad, or touch), with a progress bar. It ends with **SURPRISES!**, a 22-second teaser of the
  mishaps: nine real gags (dog, hole, fireball, mower, ball burst, pigeons, stretcher, coach rant,
  arrest), each fast-forwarded off screen to its best moment and shown for about two seconds under
  its name on a dark band, with a light flash at each cut (`Teaser.cs`). Fire / tap / swipe skips
  to the next scene, Esc / back leaves, P pauses; at the end it returns to the menu (`Tutorial.cs`).
* **Training**: you against ten cones and a real keeper, no clock. The cones are fixed: a slalom in
  the middle, two "defenders" at the edge of the box, two on the wings and one at the near post for
  crosses. The ball bounces off the cones, and dribble into one and you lose it. Restarts are always
  yours: a shot wide comes back as a free kick from 25 m, and the keeper always gives you the ball
  back. Tips scroll at the bottom (different for keyboard and touch).
  Three tabs under the top bar, left, switch what you practise (tap or click them, or press **T**):
  **MATCH** (the above), **PENALTIES** (one after another against the keeper) and **FREE KICKS**
  (from a new spot each time, 18-30 m out, over a four-man wall that stands still). In the last two
  the cones are stacked by the touchline and the counter reads goals / attempts; an attempt ends with
  a goal, the ball out, the keeper or the wall holding it, or after 4.5 s (`Drills.cs`). On a phone a
  tab's touch band reaches below it, so a thumb does not miss it, and never starts the stick.
* **Weather** (random by default, picked at kick-off):
  * *rain*: the ball skids (friction 2.6 instead of 4 m/s²) and bounces low; the keeper holds fewer
    shots and the wet ball squirms out in front of him, good for the rebound;
  * *mud*: patches in the boxes and midfield, the ball sticks (friction 7.5) and hardly bounces;
  * *wind*: 4-7 m/s in gusts, pushes high balls (the higher the more, up to 3-4 m on a long ball)
    and leaves ground passes alone; the arrow top left shows where it blows.
  (Snow was removed: white on white, nothing could be seen.)
  CPU passes take the pitch's friction into account.
* **Endless pitch** (no longer in the options; the code stays, `MatchOptions.LongPitch`): 525 m, five times a real pitch, like in the cartoons. Everything else is the
  same as a normal match: same grass stripes, same boxes, same radar (to scale, scrolling with the
  camera), same kick-off line-up. The teams stay a 105 m block moving with the ball: only the
  distance to goal changes.
* **Mishaps** (NO / NOW AND THEN / OFTEN, default now and then): every 2-3 minutes of play (often:
  about every minute) something silly happens, never the same thing twice in a row, never in
  training. Holes and the fireball used to be separate options; they are now two of the mishaps
  (an old saved setting can no longer switch them on permanently):
  * *Holes in the pitch*: a black hole opens (it flashes for two seconds with a "!"
  first, then stays open 14 s and closes). The ball magically steers round it; the player you
    control falls in if he runs over it (only his head and waving arms stick out) and it is a
    **goal for the other team**. CPU players go round it.
  * *Fireball*: the ball smokes for a second and a half (grey warning at the top) then
  catches fire for 6 s (flames, smoke trail, red "DON'T TOUCH IT" warning). Whoever touches it
    while it burns (trap, header, save, or still on his feet when it lights up) cannot control it:
    the ball flies off and he is **booked** (second yellow = red). The CPU gets rid of it as soon as
    it smokes and keeps away while it burns, keeper included.
  * *Coach rant*: a coach storms onto the pitch to a player about 15 m from the ball (never the
    keeper, the player you control or the one on the ball), yells at him for three seconds (red
    face, waving arms, "#@!") and walks back. First he flings his jacket away: it tumbles through the
  air and lies on the grass till half-time (just a prop, play goes over it), and he stays in his white
  shirt for the rest of the match. Play goes on: the player just stands there taking it.
  * *Dog invader*: a dog runs on, grabs the ball and zig-zags off with it. Two monkey stewards in
    hi-vis vests chase it, creep up on it from both sides, dive... and crash into each other (stars). The
    dog drops the ball at the referee's feet, sits wagging its tail and trots off.
    The dog is slower than a player (6.3 m/s against 8): while it has the ball, the player you
    control (the only one not frozen watching) can run up to it and take it back (within 1.3 m).
    Then play just goes on, no free kick, the clock runs again and the dog and the stewards leave.
  * *Ball burst*: on the next really hard shot, BANG: the ball whizzes about like a let-go balloon
    and lands flat. A monkey ball boy runs on with a new one and takes the dead one away.
  * *Mower*: a monkey groundsman crosses the pitch on his yellow ride-on mower during play, slowly,
    looking at nobody, leaving a freshly mown stripe: players get shoved aside, the ball bounces off.
  * *Pigeons*: a flock lands near play and pecks about until the ball or a player comes near, then
    they all take off. Once in three times a single pigeon sits on a crossbar instead, and knocks
    back a shot that hits it.

  The dog and the burst ball stop play like the stretcher (players stand
  and watch, the clock stops) and it restarts with a free kick without a wall to the side that had
  the ball (for the dog only if nobody took the ball back: the free kick is given when it heads for
  the referee); the mower and the pigeons happen while play goes on.

Always on in matches (not in training):

* **Stoppage time**: each half gets a little added time at random (about 1-4 match minutes, scaled to
  the chosen length), shown on the clock as `45'+2`. The clock sits in the middle of the scoreboard
  strip (on a phone right of the pause button) over a bar that fills through the half: green, yellow
  from 70%, red for the last 10%, blinking red/orange through the added time. When it runs out the referee waits if play is
  interesting: a penalty, a corner or free kick near a box, the ball near a box or a shot on its way
  to goal. That "let play" window is capped (12% of the half), so a half can never drag on.
* **Extra time and penalties**: a drawn match goes to two short halves of extra time (a third of a
  normal half each, ends changed, `ET1`/`ET2` on the clock). Still level: a **penalty shoot-out**,
  best of five, stopping early once one side can no longer catch up, then sudden death in pairs.
  The camera frames the goal, a panel at the bottom shows each kick (green = scored, red X =
  missed, hollow = to take) and blinks on the side shooting. When you shoot: stick for the side,
  tap or hold Fire (or swipe). When you save: hold left/right to dive (see Penalty above). The
  final screen says who won on penalties and by how much; the clock shows "PENS".

* **Referee**: a man in black on the pitch, following play from a diagonal; he walks over and holds
  up the card at every booking.
* **Coaches**: one per team on the left touchline, level with his own half, pacing and shouting
  instructions. He jumps for joy when his team scores; when they concede he throws his jacket on
  the ground and stamps on it ("#@!").
* **Referee KO**: about once a match the referee gets too close to play and the next fast ball
  knocks him out (stars). He gets up,
  staggers round in circles and blows his whistle pointing at the crowd ("?"). Play waits for him
  and restarts with a free kick without a wall to the side that touched the ball last.

* **Player specialities**: each team has a *GOAL MACHINE* (shots +12%), a *SPEEDY WINGER* (+10%
  speed) and a *HATCHET MAN* (slides three times as often, wins more tackles, gets booked more
  easily); sometimes the keeper is a *BUTTERFINGERS* (holds fewer shots and lets them slip). When one
  of them gets the ball a coloured tag with number and speciality appears over his head (at most
  once every 25 s per player).
* **Stretcher**: after a nasty foul (from behind and carded, about once a match) the victim stays
  down with stars round his head. Two monkeys (all the support staff are monkeys: stretcher
  bearers, stewards, ball boy, groundsman and police) come in with a stretcher from the nearest touchline
  and load him; a few steps later the stretcher wobbles ("!"), tips back and he flies off the back
  end head over heels (`Scene.FallTime`, an arc drawn from `Scene.SinceFall`), lands with a bounce,
  a cloud of dust and a big "SDENG!" (THUD! / ¡PUMBA!), and lies there while they walk on with
  the empty stretcher. Then he gets up shaking his fist ("#@!"), the monkeys turn round ("!") and
  run for it, and he chases them off the pitch. Play waits for the whole gag and the camera
  watches it. Then a **substitute** comes on: on that team's bench (a dugout just outside the
  left touchline, back wall in team colours, three subs sitting) one gets up, walks to the
  touchline, does a few star jumps and runs on with number 12, 13 or 14. Play waits for him (about
  4 s, the camera follows). Three substitutions a match; after that the side plays a man down
  (never fewer than seven).
* **Knocks**: any other foul leaves the victim hurt for 8-20 s of play: he runs at 82% speed and a
  small red cross on white shows beside his head until it wears off.
* **Sending-off**: about half the reds (`Match.CriminalChance`) are a **criminal foul**: "FALLO
  CRIMINALE!" flashes over the red card and the police come (below). The others just walk off
  (`SceneKind.WalkOff`): he stomps to the nearer touchline, stopping every few steps to turn round
  and wave both arms at the referee, a speech bubble of curses ("#@!", "@#$!") over his head.
  Play waits only 1.8 s, then restarts while he is still on his way.
* **Arrest**: at a criminal foul an American police car (the black-and-white cruiser everyone
  knows from the films: white doors and roof, a gold star on the door, a red and blue light bar,
  a push bar, no words) drives on from the nearest touchline and parks beside the player. Two
  monkey cops (navy uniform, peaked cap, badge, sunglasses) jump out, cuff him ("CLICK!"),
  frog-march him to the back door under an "ARRESTED!" sign, bundle him
  in, climb in after him, the door slams and the car drives off. Like the stretcher, it is a big
  moment: play (and the clock) waits for the whole scene, the camera watches it and the other
  players keep 7 m away.

* **Terraces and final whistle**: the two ends are the teams' *curve*: the blues behind the top
  goal, the reds behind the bottom one, packed with fans in their colours, big two-tone flags and
  banners along the front rail (lettering only hinted). The side stands are mixed, in red, blue and
  neutral patches. When a team scores, and when it wins, its terrace goes wild: fans jump, raise
  their arms and scarves, flags wave. At the final whistle the winners run to their terrace, arms up,
  and celebrate there for about six seconds, one of four at random: a jumping huddle, a conga line,
  aeroplanes, or a row bowing to the fans (in a Mexican-wave ripple). The camera goes to watch and the
  FULL TIME panel moves out of the way. The advertising boards carry made-up logos (`?noads` for plain strips).

**Campionato.** Seconda riga del menu, pensato per giocare una partita da 3 minuti e chiudere:
due tocchi dal menu al calcio d'inizio, nessuna rosa da gestire. Tre divisioni da otto (LEGA DELLE
SCHIAPPE, DEI MEDIOCRI, DEI QUASI BRAVI), girone di sola andata da 7 giornate (`League.Fixture`, metodo
del cerchio). La prima volta si sceglie la squadra fra le otto della LEGA DELLE SCHIAPPE (A.S. ULTIMA
SPIAGGIA, la squadra di casa senza difetti né pregi, o una delle sette della coppa con il suo
carattere; `League.Choices`, `League.Me`, griglia 4×2 come in coppa) e la si tiene per tutte le
stagioni; si parte sempre dal fondo. Poi una sola schermata: la
classifica (zone promozione/retrocessione), l'ultima giornata e PROSSIMA con il livello della CPU,
poi GIOCA. Le altre tre partite della giornata sono inventate in base alla forza delle squadre
(`League.Strength`, `League.Simulate`). Il pareggio resta pareggio (`MatchOptions.Draws`: niente
supplementari né rigori). A fine stagione salgono le prime 2 e scendono le ultime 2 della divisione
sopra (le stagioni delle altre divisioni sono inventate per intero), con la pagina PROMOSSI! /
SALVI / RETROCESSI / CAMPIONI! e il cucchiaio di legno all'ultimo delle schiappe; NUOVA STAGIONE
riparte, NUOVO CAMPIONATO torna alla scelta della squadra e ricomincia da zero (stagione 1). Il
salvataggio è `L2|...|me`; un vecchio `L1` (senza scelta) si carica come ULTIMA SPIAGGIA. La CPU non segue il LIVELLO CPU ma la forza dell'avversario (`League.DifficultyOf`): in basso
quasi tutti FACILE o NORMALE, in alto DIFFICILE e MEGA DIFFICILE. Un titolo vinto va nell'albo d'oro.
Si salva dopo ogni partita; MENU lascia il campionato dov'è.

Uscire a metà di una partita di campionato o di coppa la perde **0-3 a tavolino**
(`Game.ForfeitGoals`): il primo ESC / indietro mette in pausa e lo dice.

Le 24 squadre: le otto della coppa (id 0-7), A.S. ULTIMA SPIAGGIA (8), sette MEDIOCRI (9-15: ATLETICO
DIVANO, REAL PANCHINA, DINAMO PIGIAMA, SPORTING RITARDO, UNIONE SUOCERE, CALCIO GRIGLIATA, ASD
LOMBAGGINE) e otto QUASI BRAVI (16-23: FC PALO E TRAVERSA, ATLETICO SECONDO POSTO, SCARPINI DI LATTA,
SPORTING SELFIE, OLIMPIA GEL, UNIONE PROCURATORI, FC TIKI TAKA, A.C. PRIMEDONNE). I nomi sono tradotti
(la battuta è nel nome: SOFA SO GOOD FC, TIN BOOTS FC, CF DIVOS...); carattere in `League.Style`,
maglie in `game.js`.

**Torneo: COPPA DELLE SCHIAPPE.** Terza riga del menu. Otto squadre di fantasia, eliminazione diretta
(quarti, semifinali, finale), partite della durata scelta nelle opzioni (3 minuti di default) e un
pareggio va subito ai rigori (`MatchOptions.StraightToPenalties`, niente supplementari). Due tocchi
dal menu al calcio d'inizio: scegli la squadra (griglia 4×2 con maglia, carattere e riga ironica),
poi la lavagna col tabellone e GIOCA. Le altre partite del turno sono inventate al momento
(`Cup.Simulate`: gol più o meno alla Poisson, pareggio ai rigori). La CPU migliora a ogni turno
rispetto al LIVELLO CPU: quarti un gradino sotto, semifinale al livello, finale un gradino sopra
(`Cup.DifficultyFor`). Persa una partita: ELIMINATI, con il **RICORSO AL TAR** che la fa rigiocare
subito, una volta sola per torneo; TORNA AL MENU chiude il torneo. Finale vinta: festa in curva,
poi CAMPIONI DEL QUARTIERE! con la coppa e l'albo d'oro (data e squadra, salvato dal browser).
La coppa si salva dopo ogni partita: MENU dalla lavagna la lascia dov'è e TORNEO la riprende (anche
dopo giorni). Uscire a metà di una partita la perde 0-3 (resta il ricorso al TAR).

Le squadre (`Cup.Styles` in C#, nomi, maglie e battute in `game.js` / `i18n.js`) hanno carattere
fatto con quello che il motore ha già: tratti, le leve del livello CPU come moltiplicatori, un
imprevisto preferito (metà delle volte è il loro) e un campo di casa.

| Squadra | Maglia | Carattere |
|---|---|---|
| ATLETICO BAR SPORT | giallo-nera | due bomber, difesa allegra (presa -4 punti) |
| DINAMO CONDOMINIO | grigia | tre macellai, scivolate ×1.8 |
| VIRTUS PENSIONATI | bianca | lenti (corsa 0.88, accelerazione 0.85) ma precisi (errore ×0.6) e lucidi |
| SPORTING PALTA | arancione | si gioca sempre nel fango |
| OLIMPIA TOSAERBA | verde | il tosaerba |
| UNIONE PICCIONI | grigio-azzurra | i piccioni |
| FC SBROCCO | rosso fuoco | due macellai, l'allenatore che sbrocca è quasi sempre il loro |
| POLISPORTIVA CUGINI | viola | portiere saponetta, sempre |

I nomi sono tradotti per lingua (la battuta sta nel nome): in inglese SPORTS BAR ATHLETIC, DYNAMO TOWER
BLOCK, PENSIONERS UNITED, SPORTING CLAGGY, LAWNMOWER ROVERS, PIGEON UNITED, MELTDOWN FC, COUSINS
ATHLETIC; in spagnolo ATLETICO BAR PEPE, DINAMO ESCALERA B, REAL JUBILADOS, SPORTING BARRIZAL,
OLIMPICO CORTACESPED, UNION PALOMAS, CF ARREBATO, DEPORTIVO PRIMOS (`cup.teams` in `i18n.js`).

In partita le due squadre hanno le loro maglie (la seconda passa alla maglia da trasferta se i colori
si somigliano), i portieri un colore che nessuno dei due ha, curve e striscioni nei loro colori, e
sul tabellone il codice di tre lettere (BAR, CON, PEN...). Il lato C# scrive pagina, tabellone,
risultati e maglie nel buffer (`RenderLayout.Cup*`); i tocchi arrivano con `GameHost.CupTouch`.

**Livello CPU.** Riga delle OPZIONI, sotto la durata: FACILE / NORMALE (default) / DIFFICILE /
MEGA DIFFICILE. Tocca solo la squadra CPU che affronta un umano (`Difficulty.cs`, `Match.SkillOf`): i
compagni dell'umano, la demo e CPU contro CPU usano NORMALE. Le leve (facile / normale / difficile / mega):

- corsa (0.88 / 1 / 1.14 / 1.2), accelerazione (0.75 / 1 / 1.5 / 1.8), tempo per decidere
  (×1.5 / 1 / 0.45 / 0.3), errore al tiro (×2 / 1 / 0.35 / 0.12), presa del portiere
  (-12 / 0 / +12 / +18 punti), scivolate (×0.6 / 1 / 2 / 2.6), potenza di tiro (1 / 1 / ×1.1 / ×1.32:
  un tiro più forte si para peggio);
- con la palla: velocità in dribbling (×0.95 / 1.08 / 1.1 / 1.18, sopra la corsa: a DIFFICILE il
  portatore CPU va a 8.5 m/s, a MEGA a 9.6, più dei tuoi 8, e non lo riprendi da dietro), protezione
  palla (la tua probabilità di rubarla ×1.3 / 0.7 / 0.35 / 0.2), passaggi rasoterra più tesi
  (×0.9 / 1.15 / 1.3 / 1.4), distanza a cui sente il pressing e cerca il passaggio (2 / 3 / 3.5 / 3.5 m),
  voglia di tirare (×0.7 / 1 / 1.35 / 1.15: MEGA tira meno da lontano e porta palla più vicino). Il
  tiro da oltre 20 m non dipende da quanto spesso la CPU decide (altrimenti chi pensa più in fretta
  tirerebbe da lontano di continuo);
- lo spettacolo: tiro a giro (`AiCurlShot`, 8% / 25% / 50% / 55% dei tiri da oltre 9 m: parte fuori dal
  palo lontano dal portiere e rientra, il portiere lo legge peggio, -15 punti di presa), colpo d'autore
  (`TryAiFlair`, 12% / 45% / 75% / 90% dei palloni giusti in area, molto meno se è un rasoterra:
  rovesciata, sforbiciata, volée, tuffo di testa, anche al primo controllo), cross dal fondo e palla
  filtrante per chi è libero più avanti (25% / 55% / 85% / 95%), inserimenti in area degli attaccanti
  quando la CPU ha palla (`CpuAttackRun`, 30% / 85% / 100% / 100% dei ripensamenti);
- il gioco corale (`Skill.Build`, 0.03 / 0.05 / 0.14 / 0.2): fuori dagli ultimi 45 m, quando un
  avversario gli viene incontro (entro 9 m, ma non ancora addosso), la CPU fa girare palla prima che
  arrivi, solo verso un compagno smarcato (6 m liberi) su una linea pulita (4 m): niente regali. Chi ha
  passato scatta 11 m avanti, dalla parte opposta al ricevente, per il dai e vai (`GiveAndGo`, 3 volte
  `Build` per passaggio: quasi sempre a DIFFICILE e MEGA, mai a FACILE e NORMALE). Negli ultimi 45 m
  torna il dribbling, il cross, la palla filtrante e il tiro.

Nel torneo il livello sale di turno in turno attorno a quello scelto: da DIFFICILE la finale è MEGA.

Simulazione con un umano automatico che pressa sempre il portatore e tira da 20 m (200 tempi di
2 minuti per livello), a tempo:

| livello | gol CPU | gol umano | tiri CPU | tiri a giro | colpi d'autore | azioni da 4+ passaggi | gol da azione di 3+ passaggi |
|---|---|---|---|---|---|---|---|
| facile | 0.01 | 1.51 | 0.0 | 0.00 | 0.00 | 0.08 | 0.00 |
| normale | 0.21 | 0.72 | 0.8 | 0.12 | 0.12 | 0.16 | 0.03 |
| difficile | 0.59 | 0.56 | 2.2 | 0.58 | 0.45 | 0.68 | 0.17 |
| mega difficile | 0.74 | 0.44 | 2.7 | 0.69 | 0.49 | 1.14 | 0.28 |

Senza il gioco corale DIFFICILE e MEGA facevano 0.40 e 0.70 azioni da 4+ passaggi e segnavano un
po' di più (0.65 e 0.85): contro un umano automatico che pressa sempre alla perfezione ogni
passaggio in più è un rischio, contro una persona molto meno. Il dribbling resta l'arma negli ultimi
metri, la costruzione serve a uscire dal pressing.

Prima della prima taratura la CPU a DIFFICILE segnava 0.08 gol a tempo (0.6 tiri): l'umano la
riprendeva sempre in dribbling e la CPU non portava mai uomini in area.

**OPZIONI al tocco.** Un tocco su una riga la seleziona soltanto; un tocco sulla riga selezionata la
cambia (metà sinistra indietro, destra avanti). INDIETRO va subito. Prima ogni tocco cambiava la riga
sotto il dito: le righe sono vicine e un dito che finiva su LINGUA (allora subito sopra INDIETRO)
portava l'italiano allo spagnolo senza che nessuno se ne accorgesse. Ora la lingua non è più tra le
opzioni.

**Vibrazione (haptics).** Il match alza flag `Haptic` (`Haptics.cs`) dal punto di vista del lato umano:
gol fatto, gol subito, palo/traversa, parata del proprio portiere, contrasto vinto, colpo d'autore,
espulsione o palla esplosa, rigore sbagliato, vittoria. `Game` li scrive nello slot `Haptics` del
buffer (zero durante il tutorial) e `haptics.js` li traduce in pattern `navigator.vibrate`: uno alla
volta, il più importante interrompe quelli minori. È sempre attiva (non è più tra le opzioni). Solo Android (il
manifest dichiara `VIBRATE`); iPhone Safari non ha la Vibration API. `?haptics` apre un banco prova:
un pulsante per momento con il pattern modificabile (salvato in `localStorage`, il gioco usa quello).

With `?debug` in the URL the browser console has `__calcio.debug('hole' | 'fire' | 'foul' | 'red' | 'sendoff' | 'shot' | 'knock')`
to make a hole appear in front of your player, light the fireball, or trigger a foul with stretcher,
a sending-off with arrest, one where he walks off, or a shot into the top corner (to watch the net bulge), or a knock on your player (red cross, slower); and
`'dog' | 'burst' | 'refko' | 'mower' | 'pigeons' | 'bar' | 'coach'` to start a mishap now; `'party[:jump|conga|plane|bow][:blue]'` ends the match with that celebration; `'flair:bicycle'`
(also `diving`, `scissor`, `slide`, `firsttime`, `header`) has a team-mate put in the ball for that
showpiece, already booked; `'added'` jumps to two seconds before the end of the half (to watch
stoppage time) and `'pens'` levels the score and starts the shoot-out at once.

## Architecture

```
CalcioPixel.Core    pure game logic (no browser dependency), deterministic for a given seed
CalcioPixel.Web     Blazor WASM host: one component with the <canvas>, and GameHost ([JSExport]/[JSImport])
  wwwroot/js/game.js  renderer, input, audio: the JavaScript side, deliberately thin
  wwwroot/js/i18n.js  every text the player sees, per language
  wwwroot/js/touch.js touch controls
CalcioPixel.Tests   xUnit on the Core
```

**The C# ↔ JS boundary.** JavaScript keeps the `requestAnimationFrame` loop and calls
`GameHost.Frame(dt, p1, p2)` (`[JSExport]`) every frame, passing the keys as a bitmask. C# advances
the simulation and fills a single `double[]` (layout in `RenderLayout.cs`: camera, score, ball,
weather, holes, fire, language, stoppage time, shoot-out and tutorial state, substitutions used (94/95), terraces (96/97),
haptics and options (100-103), the cup (104-165: page, cursor, draw, results, kits), then from slot
`PlayersStart` = 168 up to 56 sprites × 8 values for players, cones and scene actors),
handed over with **one** `[JSImport] Render(Span<double>)` call marshalled as `JSType.MemoryView`:
a view on WASM memory, no per-sprite copies or serialisation. JS takes a `slice()` and draws. So
there are two interop calls per frame, whatever the number of objects on the pitch.

**Fixed timestep.** `Game.Update` accumulates real time and steps `Match` at exactly 60 Hz
(`Match.Dt`), so the physics is the same at 60, 120 or 144 Hz. A press shorter than a tick is held
until at least one tick has seen it (otherwise short taps would be lost on 120 Hz monitors).

**Ball.** 2D position on the ground plus height `Z`; gravity, bounce with a restitution coefficient,
constant rolling friction on the ground, air drag. Spin (`Spin`, rad/s) rotates the velocity vector
every step (`v += Perp(v) · spin · dt`): a simplified Magnus effect that gives the banana curve. In
flight the ball is integrated in 4 substeps per tick, so at 30 m/s it does not "jump" the posts
(6 cm radius).

**Rules.** Goals (ball over the line between the posts and under the bar), posts and bar,
throw-ins, corners, goal kicks, kick-off, two halves with change of ends (plus stoppage time, extra time and a penalty shoot-out on a draw), advertising boards, sliding
fouls with free kicks (wall), penalties, yellow and red cards. No offside, as in the arcade games of
the time.

**Pace.** Deliberately twitchy: the controlled player accelerates at 140 m/s² (turns and sprints
almost instantly), CPU 55 m/s², running 8 m/s, shots up to 36 m/s, firmer passes, a responsive
camera, set pieces taken at once.

**AI.** 4-4-2: every player has a "home" position in team-relative coordinates (X in [-1, 1], depth
0-1) that shifts with the ball and possession; defenders stay between ball and goal. One or two
"chasers" per team go for the ball (its landing point if in the air, the intercept point if it
rolls). The player on the ball decides at intervals: shot (more likely the closer), pass (score =
progress + receiver's space + clear passing lane) or dribble towards goal, dodging the opponents in
front. Ground passes are given the speed to arrive at about 8 m/s (`v0² = v1² + 2ad`), lofted balls
when the lane is closed. The keeper stands on the ball-goal bisector, dives on the predicted path and
saves with a probability that drops with shot speed (one draw per kick, via `Ball.KickId`).

**Balance.** The `Cpu_versus_cpu_plays_a_whole_match` tests play whole matches with nobody at the
controls. Over 20 matches of 2×4 minutes (with specialities) the CPU averages about 6 goals (5-6 in
mud and wind, 7-8 in rain), 5 fouls, 2 yellows, 0.4 reds and 0.7 stretchers a match. On the
endless pitch goals drop below 2: it is a long way to goal. Holes do not affect CPU v CPU matches
(only the player you control falls in), and the fireball books the CPU almost never, since it keeps
away. Out of 40 penalties it scores between half and 90% (test).

**Graphics.** Players hand-drawn in code (`drawStanding`/`drawLying`), lit from the top left: a
diagonal shadow down to the right (the ball's moves away as it rises), the right side of shirt,
shorts and arm in shade. Goals are drawn in the same cheap 3D (screen y = ground y - height):
2-pixel posts and bar, a mesh on the back, sides and roof, and a net that bulges where the ball
hits it and springs back. The ball is deliberately oversized (4×4 rounded pixels, 5×5 when high,
against 11-pixel players) so it reads. The icon (`icon-192.png`, `icon-512.png`) is an original
pixel ball with "UZ" on striped grass, drawn for this game.

## Download

Release build with trimming and `InvariantGlobalization`: about 2.0 MB Brotli-compressed (6.3 MB
uncompressed), almost all .NET runtime. The game logic (`CalcioPixel.Core.wasm`) is a few tens of KB.

## APK Android di prova

`android/build.sh` produce un APK (WebView che serve la build Blazor dagli asset, origine
`https://appassets.androidplatform.net/`) **senza Android SDK**: stub `android.jar`, `dx` e `apksig`
da Maven Central; manifest binario e `resources.arsc` scritti da `android/mkapk.py`.
Android 7+ (minSdk 24, firma v2), orizzontale a schermo intero. La chiave di test `android/uz.p12`
è generata al primo build e resta fuori da git.
L'APK pubblicato è `android/dist/uz-soccer.apk` (committato già firmato, come `lecco-3d/dist`): il
workflow di Pages lo copia in https://uz-cod.github.io/sandbox/calcio-pixel/uz-soccer.apk. Per
aggiornarlo: `android/build.sh android/dist/uz-soccer.apk` con la stessa chiave, poi commit.
`START='index.html?haptics' android/build.sh out.apk` fa una build di prova che parte da un'altra pagina.

**Tasto indietro** (`MainActivity.onBackPressed` → `window.uzBack()` → `GameHost.Back()` →
`Game.Back()`): non chiude mai l'app al primo colpo. In partita/allenamento il primo back mette in
pausa (con la scritta "INDIETRO DI NUOVO: MENU INIZIALE"), il secondo dalla pausa torna al menu; a
fine partita va subito al menu. Nel menu da OPZIONI/lingua torna alla pagina principale; lì il primo
back mostra "PREMI DI NUOVO INDIETRO PER USCIRE" per 3 s (annullato da qualunque altro tasto o tocco)
e il secondo chiude l'app. Se la pagina non ha ancora caricato l'hook, back chiude come al solito.
