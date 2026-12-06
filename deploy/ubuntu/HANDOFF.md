# L.U.K.E. kiosk handoff

This is the starting point for whoever looks after the L.U.K.E. kiosk next.
Read it top to bottom once. For how the setup works in detail, see
[README.md](README.md).

## 1. Start here

**What the kiosk is.** L.U.K.E. (Lipscomb University Kiosk Experience) is a
touch screen in a lobby. It runs a Next.js web app, shown fullscreen in Google
Chrome on an Ubuntu mini PC. The app code is in this repo. This folder
(`deploy/ubuntu/`) holds the scripts that turn the PC into a kiosk.

**Where things stand.**

- The app runs on the real kiosk, but it is **started by hand** (section 5).
- The automatic setup (`setup.sh` and two systemd services) is written and
  merged, but **has not been run on the kiosk yet**.
- Touch works, thanks to two **manual** fixes that `setup.sh` doesn't make yet
  (section 4).

**Your first 3 things:**

1. Read section 4 (touch frame). It's the part most likely to bite you.
2. On the kiosk, check that the two touch files exist, and run
   `lsb_release -a` to record the Ubuntu version (section 3).
3. Test `setup.sh` on the kiosk, following section 6 and the test plan in
   section 2.

## 2. Current status

**Not yet verified on the kiosk:**

- `setup.sh`, `luke2-web.service` and `luke2-kiosk.service`. They were added
  in ticket L20-62 ([PR #40](https://github.com/Lunatic-Labs/LUKE2/pull/40))
  and tested only in containers. Testing them on the kiosk is Jira ticket
  [L20-64](https://rubricapp.atlassian.net/browse/L20-64).

**Verified on the real hardware:**

- The app runs as a Next.js standalone build.
- It was launched by hand in cage, with Google Chrome.
- The screen is rotated to portrait.
- Touch works: taps, drag, drawing, and the carousel.

### Test plan for setup.sh

This is the 7-step plan from the L20-62 PR.

- [ ] 1. `cd ~/luke2 && git pull`, then `sudo ./deploy/ubuntu/setup.sh`. It
      should end with "All done".
- [ ] 2. `sudo reboot`. After the disk passphrase, the kiosk comes up in
      portrait with no other steps.
- [ ] 3. Ctrl+Alt+F2 shows a login prompt. Ctrl+Alt+F5 goes back to the kiosk.
- [ ] 4. Videos play, seeking works, and the thumbnails show a frame.
- [ ] 5. A camera photo saves and shows up in the gallery.
- [ ] 6. Run `sudo ./deploy/ubuntu/setup.sh refresh` 4 times. Only 3 releases
      are left in `~/luke2/.releases`.
- [ ] 7. `sudo systemctl restart luke2-web`. The kiosk comes back on its own.

## 3. Hardware

| Part | Details |
|---|---|
| PC | KAMRUI mini PC. Intel Celeron N5105, 12 GB RAM, 256 GB SSD. |
| Second drive | 238 GB internal drive (`sdb`) with the old Windows install. **Don't wipe it without asking the team.** |
| Screen | TV mounted in portrait. |
| Camera | Logitech webcam. |
| Touch | IR touch frame. USB ID `aaec:c021`, "Multi touch overlay device". |
| Keyboard and mouse | Logitech wireless. For maintenance only. |

To-do: confirm the Ubuntu version and write it here.

```bash
lsb_release -a
```

## 4. Touch frame: the big gotcha

This is the most important section. Without these fixes, touch doesn't work.

### The problem

With the normal `hid-multitouch` driver, the frame disconnects and reconnects
every 1.5 to 3 seconds. `dmesg` shows clean "USB disconnect" lines and no
errors.

Already ruled out:

- two kernels (7.0.0-43 and 7.0.0-44)
- three different USB ports
- USB autosuspend

### What didn't work

The quirk `usbhid.quirks=0xaaec:0xc021:0x20000000` ("no init reports")
stopped the resets. But then the frame stopped sending touch data, and its
touch interface gave I/O errors.

**Do not put this quirk in GRUB.**

### The fix in use

Block `hid-multitouch`. The frame then runs through `hid-generic` as an
absolute mouse.

- Works: taps, drags, drawing, the carousel.
- Limits: one finger only, no pinch or multi-finger gestures, and a mouse
  cursor is visible.

It takes two files.

**File 1: block the driver.**

```bash
echo 'install hid_multitouch /bin/false' | sudo tee /etc/modprobe.d/no-multitouch.conf
sudo update-initramfs -u
```

The driver loads early in boot, so the block must also be in the initramfs.
That's what `update-initramfs -u` does.

**File 2: match touch to the rotated screen.**

```bash
sudo tee /etc/udev/rules.d/99-touch-rotate.rules >/dev/null <<'EOF'
ACTION=="add|change", KERNEL=="event*", ATTRS{idVendor}=="aaec", ATTRS{idProduct}=="c021", ENV{LIBINPUT_CALIBRATION_MATRIX}="0 -1 1 1 0 0"
EOF
```

This matrix matches `wlr-randr --transform 90` in `kiosk.sh`. **If the screen
rotation ever changes, this matrix must change too.**

Reboot after adding both files.

### How to check it worked

- [ ] `lsmod | grep hid_multitouch` prints nothing.
- [ ] `sudo libinput debug-events` shows a `DEVICE_ADDED` line for the frame
      that ends in `calib`, and taps show up as `POINTER_` events.

`libinput` comes from the `libinput-tools` package. Install it with
`sudo apt install libinput-tools` if the command is missing.

### Not automated yet

Neither file is created by `setup.sh`. **A fresh install has no working touch
until they are added.** Adding them to `setup.sh` is a top to-do.

### Useful debug commands

```bash
sudo dmesg -w                 # watch USB connects and disconnects live
lsusb                         # the frame shows as aaec:c021
sudo libinput list-devices    # what libinput sees, and its settings
```

## 5. Running the kiosk by hand

This is how the kiosk runs today, until `setup.sh` is tested.

### Build

**Before rebuilding an existing manual install:** stop the manual server and
back up `~/luke2/.next/standalone/data/`, if it exists, to a location outside
`~/luke2/.next/`. Migrate its `camera-pics/` and `trivia-scores/` contents to
the corresponding `~/luke2-data/` directories, preserving any existing data
there. Then use the persistent-data launch below or `setup.sh`; creating
those directories and setting environment variables does not migrate files.

```bash
cd ~/luke2
npm ci            # first time, or after package.json changes
npm run build
cp -r public .next/standalone/ && cp -r .next/static .next/standalone/.next/
```

A standalone build leaves out `public` and `.next/static`. The `cp` line puts
them back.

### Launch

Run this from a **text console** (Ctrl+Alt+F3, log in as `lukeuser`), not
from a terminal inside a desktop:

```bash
cd ~/luke2
HOSTNAME=127.0.0.1 node .next/standalone/server.js & cage -s -- ~/kiosk.sh
```

- Use `&`, not `;`. The server never exits, so with `;` cage never starts.
- `HOSTNAME=127.0.0.1` keeps the server off the network.
- `npm start` and `next start` don't work with `output: "standalone"`. Next
  prints a warning and says to use `server.js`.
- `lukeuser`'s `~/.bashrc` has the aliases `luke-start` and `luke-stop` for
  this. Run `alias luke-start` to see what it does.

### Where data goes in a manual launch

`server.js` switches into `.next/standalone` when it starts. So by default,
camera photos and trivia scores are saved in `.next/standalone/data/`, and
**the next `npm run build` deletes them.** `data/options.txt` isn't read
either.

To keep data safe, point it outside the build, the same way the services do:

```bash
cd ~/luke2
mkdir -p ~/luke2-data/camera-pics ~/luke2-data/trivia-scores
HOSTNAME=127.0.0.1 CAMERA_DIR=$HOME/luke2-data/camera-pics TRIVIA_SCORES_DIR=$HOME/luke2-data/trivia-scores OPTIONS_FILE=$HOME/luke2/data/options.txt node .next/standalone/server.js & cage -s -- ~/kiosk.sh
```

### Videos

Videos live in `~/luke2/public/videos` and are not in Git. The `cp -r public`
step copies them into the build. With the services, they move to
`~/luke2-data/videos` instead (see [README.md](README.md#videos)).

## 6. Before running setup.sh the first time

- [ ] **Remove the old manual auto-start.** Otherwise it also runs when you
      log in on the admin console.
  ```bash
  sudo rm /etc/systemd/system/getty@tty1.service.d/override.conf
  sudo systemctl daemon-reload
  ```
  Then remove any launch block from `~/.bash_profile` and `~/.bashrc`.
- [ ] **Add the two touch files** from section 4 if they're missing.
- [ ] **Check your sudo password works.** After setup, the only login is on
      tty2.
- [ ] **Know what changes.** `setup.sh` overwrites `~/kiosk.sh` (it prints
      the old one first), disables the desktop (GDM), and turns off text
      logins except tty2.

After the reboot, **test Ctrl+Alt+F2 (the admin console) first.** If it
works, go through the rest of the test plan in section 2.

## 7. Getting unstuck

**Switching consoles**

| Setup | Admin login | Kiosk |
|---|---|---|
| With `setup.sh` | Ctrl+Alt+F2 | Ctrl+Alt+F5 |
| Manual launch (today) | Ctrl+Alt+F3 or F4, then `luke-stop` | the console you launched from |

After `setup.sh`, F3 and F4 have no login. Only F2 does.

**Fully frozen.** Hold Alt+PrintScreen and press S, then U, then B. That's a
safe reboot: sync disks, make them read-only, reboot. Use the power button
only as a last resort.

**Console text is tiny on the 4K screen.**

```bash
setfont -d /usr/share/consolefonts/Lat15-TerminusBold32x16.psf.gz
```

**GRUB menu.** Hold Shift, or tap Esc once, right at power on. Tapping Esc
several times drops you to a `grub>` prompt. Type `normal` to go back.

## 8. Network

- Campus Wi-Fi (LUBisonNet, LipscombGuest) blocked the PC after the move to
  Linux. A phone hotspot worked for setup.
- Guest access was later granted through Dr. Hammond and IT, but it isn't
  reliable yet. A dedicated network account is still pending.
- There is **no remote access** yet. The guest network probably blocks
  incoming connections. Any remote tool (SSH, Tailscale, and so on) needs IT
  approval first.

`setup.sh` needs internet (apt, Node, Chrome, npm). The kiosk itself doesn't:
the app runs locally.

## 9. Known gotchas

- **Snap browsers crash under cage.** Firefox snap failed with EGL errors. Use
  the Google Chrome `.deb`, which `setup.sh` installs.
- **cage inside a desktop just opens a window.** Launch it from a text
  console.
- **The disk is encrypted.** Every boot waits for someone to type the
  passphrase. The PC has a TPM (`/dev/tpm0`), so unlocking automatically is
  possible. That's a to-do.
- **Touch rotation is tied to screen rotation.** Change one, change both
  (section 4).

## 10. Open to-dos

Most important first.

- [ ] Test `setup.sh` on the kiosk
      ([L20-64](https://rubricapp.atlassian.net/browse/L20-64), test plan in
      section 2).
- [ ] Add the touch-frame block and udev rule to `setup.sh`.
- [ ] Set `OPTIONS_FILE` in `luke2-web.service`. Right now the service never
      reads `options.txt`, so the defaults always apply.
- [ ] Confirm the Ubuntu version.
- [ ] TPM disk auto-unlock, so the kiosk can reboot with no one there.
- [ ] A stable network account, then remote access (with IT approval).
- [ ] Run the kiosk as a non-admin user.
- [ ] Read-only disk or power-loss protection. This was the original reason
      for leaving Windows.
- [ ] Decide how long camera photos are kept. Nothing deletes them now.
- [ ] Real multitouch, possibly with the new TV and digitizer.
- [ ] Rewrite any remaining stale parts of README.md.

## 11. Who to ask

- **Beshoy Iskandar**
- **Dr. Hammond**, faculty lead.
- **The current Software Studio team**, for general questions.

Never put passwords in the repo.
