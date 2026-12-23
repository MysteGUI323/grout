# Grout

A block puzzle for Android with no ads, purchases, tracking or internet access. Drag pieces onto an 8×8 board and fill a row or column to clear it. It is plain HTML, canvas and JavaScript inside a small Android app, and it also runs in a browser.

<img src="docs/powered.png" alt="Powered mode, with power tiles on the board and grout charges underneath" width="270">

## Modes

- **Classic:** clear lines and keep your streak alive. Every set of three pieces can be placed in some order.
- **Powered:** some pieces carry a power tile that goes off when its line clears, and powers can set each other off.

In both modes, many of the pieces you're dealt are planned as a route to a completely empty board. Emptying it is rare and pays 200 points. Games start friendly and get tougher as you clear lines: the pieces grow, and planned routes get rarer. Every set you're dealt can be placed in some order, unless you're holding a grout charge to get you out of trouble.

In both modes, putting a piece in the tidiest spot available is a **clean fit**. Each one in a row pays more, up to five.

| Tile | What it does |
|---|---|
| Bomb | Blows up the 3×3 around it |
| Rocket | Clears its whole row and column |
| Zap | Removes every block of its color |
| Grout | Gives you a charge that fills a gap of up to 5 squares (hold up to 3) |

## Play in a browser

```
python -m http.server 8765 --directory www
```

Then open http://localhost:8765.

## Build the Android app

You need Node.js, a JDK, and the Android SDK with build-tools and a platform installed.

```
node build.mjs
```

This writes `Grout.apk`, for Android 8 or newer. The first build creates `android/grout.keystore`. Keep that file: Android only installs an update over the old app if both were signed with the same key.

## Test the rules

```
node --test test/core.test.js test/powers.test.js test/clean.test.js
```

## Where things are

- `www/core.js`: the rules
- `www/game.js`: drawing, touch and saving
- `www/sound.js`: sound effects, made in code
- `android/`: the Android app around it
- `tools/`: scripts that draw the icon and pack the announcer and music. The original music file is not included, so `make-music.mjs` needs you to download it first; see [CREDITS.md](CREDITS.md).

The announcer, music and fonts are other people's work. See [CREDITS.md](CREDITS.md) for authors and licenses.
