# L.U.K.E. 2 on Ubuntu: boot-to-kiosk setup

> **New to the kiosk? Start with [HANDOFF.md](HANDOFF.md).** It explains where
> things stand, what is still manual, and what to do first. This README is the
> reference for how the setup works and how to deploy.

This folder turns an Ubuntu PC into a locked-down L.U.K.E. kiosk. On boot it:

1. starts the Next.js server as a systemd service, and
2. starts **cage**, a small Wayland kiosk compositor, on a text console with
   Google Chrome fullscreen inside it.

There is no desktop and no login screen. Visitors only ever see the app.

The server listens on **127.0.0.1 only**, so `/api/photos` and `/api/scores`
(which have no login) can't be reached from the network. The camera works
because `localhost` counts as a secure context for `getUserMedia`.

## Before you start

- **The disk is encrypted.** Someone must type the passphrase at every boot,
  or the kiosk waits forever. See [HANDOFF.md](HANDOFF.md#9-known-gotchas).
- **The touch frame needs two manual fixes** that `setup.sh` does not do yet.
  See [Touch frame](#touch-frame) below.

## Files

| File | What it is |
|---|---|
| `setup.sh` | The installer. `sudo ./deploy/ubuntu/setup.sh` for first setup. `sudo ./deploy/ubuntu/setup.sh refresh` to redeploy after code changes. |
| `luke2-web.service` | systemd unit. Runs the Next.js standalone server as `lukeuser`. |
| `luke2-kiosk.service` | systemd unit. Runs cage (`-d -s`) on tty5 as `lukeuser`, with `~/kiosk.sh` as its only app. Starts after the disk prompt (Plymouth) and the web service. Always restarts, with no limit. |
| `HANDOFF.md` | Start here: status, hardware, touch fix, open to-dos. |

`setup.sh` also writes `~/kiosk.sh`. It rotates the screen with `wlr-randr`
(`--scale 2 --transform 90`, portrait) and then starts Chrome with `--kiosk`.

## How it stays locked down

- **No desktop.** GDM is disabled. cage boots straight to the app.
- **One admin console.** Text logins are turned off on tty1, tty3, tty4, tty5
  and tty6. tty2 keeps a password login for maintenance, because there is no
  SSH yet. cage runs with `-s`, so **Ctrl+Alt+F2** reaches tty2 and
  **Ctrl+Alt+F5** goes back to the kiosk.
- **No browser controls.** Chrome `--kiosk` shows only the page: no address
  bar, no tabs, no settings.
- **It always comes back.** Both services use `Restart=always`. The kiosk
  service never gives up (`StartLimitIntervalSec=0`), and it restarts whenever
  the web service restarts (`PartOf=`).
- **No network exposure.** The server listens on 127.0.0.1 only.

Still open: someone with physical access and time could boot from a USB stick.
The disk encryption protects the data. A BIOS/UEFI password and turning off
USB boot would close the rest.

## Prerequisites

- **Ubuntu 24.04 LTS or newer.** The kiosk's exact version still needs
  confirming (see [HANDOFF.md](HANDOFF.md#3-hardware)).
- A user named **`lukeuser`** that can use `sudo`.
- This repo cloned at **`/home/lukeuser/luke2`**.
- Internet during setup, for apt, NodeSource, Google's apt repo and npm.
  Campus Wi-Fi has been unreliable; see
  [HANDOFF.md](HANDOFF.md#8-network).
- A display, and a webcam the OS can see (for the camera page).

Desktop or Server edition both work. cage draws the screen itself.

## First setup

Read [HANDOFF.md, "Before running setup.sh the first
time"](HANDOFF.md#6-before-running-setupsh-the-first-time) first. Then:

```bash
cd ~/luke2
sudo ./deploy/ubuntu/setup.sh
sudo reboot
```

After the reboot and the disk passphrase, the machine should:

1. run `luke2-web.service`, serving `127.0.0.1:3000`
2. run `luke2-kiosk.service`, starting cage on **tty5** once the server answers
3. show L.U.K.E. fullscreen in Chrome, in portrait, and nothing else

Running `setup.sh` from inside a desktop session does not end that session.
The change takes effect on reboot.

### What setup.sh creates

Everything runs as `lukeuser`. There are no other service users.

| Path | What it holds |
|---|---|
| `~/luke2` | The Git checkout. `setup.sh` builds from here. |
| `~/luke2/.releases/<time>-<pid>/` | One built release per run. The 3 newest are kept; older ones are deleted. |
| `~/luke2/.releases/current` | Symlink to the live release. `luke2-web.service` runs from here. |
| `~/luke2-data/camera-pics/` | Photos from the camera page. Kept across deploys. |
| `~/luke2-data/trivia-scores/` | The trivia leaderboard (`scores.csv`). Kept across deploys. |
| `~/luke2-data/videos/` | The Video Player's videos. Kept across deploys. |
| `~/kiosk.sh` | Screen rotation, then Chrome. Overwritten if it doesn't match the copy in `setup.sh`. |
| `/etc/systemd/system/luke2-web.service`, `luke2-kiosk.service` | The two services, enabled at boot. |

It also installs Node.js 22, cage, wlr-randr and Google Chrome if they are
missing. It disables GDM and every text login except tty2.

## Deploying updates

```bash
cd ~/luke2
git pull
sudo ./deploy/ubuntu/setup.sh refresh
```

`refresh` builds a new release, switches `current` to it, and restarts the web
service. The kiosk restarts with it, waits for the server, and reopens the
page. You don't need to restart it by hand.

`refresh` skips the service setup. If a `.service` file changed, run the full
`sudo ./deploy/ubuntu/setup.sh` instead.

### Videos

Videos are not in Git. With the services, they live in
`~/luke2-data/videos`. Each run of `setup.sh` (including `refresh`) also
copies over any file in `~/luke2/public/videos` that isn't there yet. It never
overwrites or deletes, so to replace or remove a video, change
`~/luke2-data/videos` directly.

## Touch frame

The IR touch frame does **not** work out of the box. It needs two manual
fixes, and **`setup.sh` does not do them yet**:

1. Block the `hid_multitouch` driver (the frame keeps resetting with it).
2. Add a udev rule so touches line up with the rotated screen.

Without them, a fresh install has no working touch. The exact files, commands
and checks are in [HANDOFF.md, "Touch frame"](HANDOFF.md#4-touch-frame-the-big-gotcha).

## Browser: Google Chrome under cage

- Chrome comes from **Google's apt repo** (`google-chrome-stable`), not a
  snap. Snap browsers crashed under cage on this machine (Firefox snap, EGL
  errors).
- `kiosk.sh` already passes `--ozone-platform=wayland`, so Chrome runs as a
  native Wayland app.
- Chrome updates with normal system updates (`sudo apt update && sudo apt upgrade`).

## Camera

`kiosk.sh` does **not** pass `--use-fake-ui-for-media-stream`. The camera
worked in testing without it.

If a camera permission prompt ever appears, a fallback is to add
`--use-fake-ui-for-media-stream` to the `google-chrome` line in
`EXPECTED_KIOSK_SH` in `setup.sh` (it auto-accepts the prompt), then run the
full `setup.sh`. Don't edit `~/kiosk.sh` directly: `setup.sh` overwrites it.

## Troubleshooting

| Problem | What to check |
|---|---|
| Server not running | `systemctl status luke2-web` and `journalctl -u luke2-web -e` |
| Black screen | `journalctl -u luke2-kiosk -e`. Look for cage seat or DRM errors. |
| Kiosk keeps restarting | `systemctl status luke2-kiosk`. It restarts 5 seconds after any crash. |
| Screen not rotated | `cat /tmp/rotate.log`, and run `wlr-randr` to see the output name. |
| Touch doesn't work or is off | See [HANDOFF.md, "Touch frame"](HANDOFF.md#4-touch-frame-the-big-gotcha). |
| Camera shows nothing | Check the webcam works (`ls /dev/video*`). See [Camera](#camera). |
| Video Player is empty | Videos go in `~/luke2-data/videos`. See [Videos](#videos). |
| Need an admin shell | Ctrl+Alt+F2 and log in. Ctrl+Alt+F5 goes back to the kiosk. If tty2 shows nothing, boot to recovery mode from GRUB and run `systemctl unmask getty@tty2.service autovt@tty2.service`. |
| Undo the kiosk | `sudo systemctl disable --now luke2-kiosk`, then `sudo systemctl unmask getty@tty1.service autovt@tty1.service getty-static.service`, and `sudo systemctl enable gdm3` if GDM is installed. |

More ways to get unstuck are in
[HANDOFF.md, "Getting unstuck"](HANDOFF.md#7-getting-unstuck).

## Known limits

- One screen only. cage fills the first display.
- `setup.sh` installs Node, cage and Chrome only if they are missing. It
  doesn't update them. Use `sudo apt update && sudo apt upgrade`.
- Ctrl+Alt+Del still reboots. That's harmless: the machine boots back into
  the kiosk after the disk passphrase.
