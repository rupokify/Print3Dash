# LayerDeck

**[Website](https://rupokify.github.io/LayerDeck/)** · [Wiki](https://github.com/rupokify/LayerDeck/wiki) · [Releases](https://github.com/rupokify/LayerDeck/releases)

A local, read-only dashboard for 3D printers that run **Klipper with Moonraker**. It was built on a **Qidi Plus 5**. See [Supported printers](#supported-printers) to check whether yours will work.
It shows each print, how much filament it used, live temperatures and the camera, and the printer's
details (fans, sensors, bed mesh, files, timelapses).

- **Read only.** LayerDeck only sends `GET` requests to the printer. It never changes anything on it.
  There are no Pause or Cancel buttons in this version.
- **History only by default.** The dashboard reads the printer's own job history, so it works right away.
  Turn on *Recording* (Advanced page) to also save temperature curves and filament per layer while a
  print runs. Prints the app didn't watch are labelled "not recorded".
- **Timelapses.** If your printer saved a timelapse of a print, it plays right on that print's page.
- **Spools.** Add the spools you buy, say which printer each is on, and the app keeps count of how much filament is left on every spool and in total. Every print is taken off the spool that was loaded, a spool can be weighed to correct the count, and the print page shows which spool it used and what it cost. It warns when a spool will not last the print that is running. This is the app's own bookkeeping and never sends anything to a printer.
- **Spoolman.** Already run [Spoolman](https://github.com/Donkie/Spoolman)? Switch the spools over to it under Manage printers. Spoolman then keeps the spools and how much is left; LayerDeck shows them, tells Spoolman how much each finished print used, and keeps the loaded spool in step with the spool's location in Spoolman. Spools live in one place at a time, so nothing is counted twice, and your built-in spools can be copied into Spoolman once.
- **Several printers.** Add as many as you have (up to 24). Each gets its own dashboard, and *All printers* shows them side by side.
- **Login.** The first time you open the dashboard it asks you to create a user name and password. After that it asks you to sign in. See [Login](#login).
- **Runs anywhere.** Python, or Docker on a NAS. It is not installed on the printer.

## Supported printers

LayerDeck talks to **Moonraker**, the web service that Klipper-based printers use. If your printer has Moonraker, it
can be added. If it doesn't, it can't, whatever the brand.

**Quick check:** open `http://<your printer's address>:7125/server/info` in a browser. If you see some text starting with
`{"result": ...`, LayerDeck can use that printer. If your Moonraker is on another port, enter the address with the
port, for example `192.168.1.50:4408`.

| | Printers |
|---|---|
| **Tested** | Qidi Plus 5, Qidi Q1 Pro |
| **Expected to work, not tested** | Other Qidi printers on QIDI's Klipper-based firmware (for example Plus 4, X-Max 3, X-Plus 3). Printers that ship with Moonraker, such as the Sovol SV08. Printers you have set up yourself with Klipper and Moonraker, such as Voron and RatRig builds. |
| **May work, depends on the firmware** | Printers that offer Klipper as an option or in a modified firmware (for example some Creality K1 and Elegoo Neptune 4 setups). Check with the quick test above. |
| **Not supported** | **Bambu Lab printers (X1, P1, A1 and so on):** they use their own protocol, not Moonraker. **Prusa printers** (PrusaLink). **OctoPrint-only** setups. **Printers on Marlin firmware** without Moonraker (many stock Ender-style printers). Printers that only work through their maker's cloud app. |

Some Qidi-specific features, such as the Qidi Box panel on the Advanced page, only show up when the printer reports them.
Everything else works with any Moonraker printer.

If you try a printer that isn't in the tested row, please [open an issue](https://github.com/rupokify/LayerDeck/issues)
and say whether it worked, so this list can grow from real results.

## Screenshots

Screenshots use sample data from pretend printers, not real prints.

![A printer's overview: live print, temperatures, filament totals and charts](docs/screenshots/overview.png)

| All printers | Print detail |
|---|---|
| ![All printers side by side, with filament by printer and recent prints](docs/screenshots/all-printers.png) | ![One print: filament used, temperatures with a hover read-out, filament per layer range, estimate versus actual](docs/screenshots/print-detail.png) |

| Prints, sortable by filament | Manage printers |
|---|---|
| ![The prints table, sorted by filament used](docs/screenshots/prints.png) | ![Edit, recolour or remove a printer](docs/screenshots/manage-printers.png) |

| Spools | One spool |
|---|---|
| ![Every spool, how much is left, and which printer it is on](docs/screenshots/spools.png) | ![One spool: what is left, the prints that came off it, weigh and correct](docs/screenshots/spool-detail.png) |

Dark mode and phone layouts:

| Dark | Phone |
|---|---|
| ![The overview in dark mode](docs/screenshots/overview-dark.png) | <img src="docs/screenshots/overview-phone.png" width="260" alt="The overview on a phone"> |

## Spoolman

LayerDeck can keep your spools in its own database (the default) or use [Spoolman](https://github.com/Donkie/Spoolman) instead. Choose under **Manage printers, Where do spools live?**. Only one is in use at a time.

When Spoolman is in use:

- **Spoolman owns the spools.** Add, edit, weigh, archive and delete them in Spoolman. LayerDeck shows them, with how much is left, and links to them.
- **Loading a spool** in LayerDeck sets the spool's *location* in Spoolman to the printer's name. Unloading puts it back where it was, or on the storage shelf you name in the settings. If you change a spool's location to a printer's name in Spoolman, LayerDeck notices within a few seconds.
- **Usage.** When a print finishes, LayerDeck tells Spoolman how many grams it used, once, so the amount in Spoolman goes down. A print that you move to another spool is corrected on both. This can be switched off. If a printer's Moonraker already reports to Spoolman itself, LayerDeck leaves that printer alone so nothing is counted twice.
- **Copy-in.** If you already added spools in LayerDeck, you can copy them into Spoolman once. You see the plan first and nothing is written until you confirm.

Your printers are still only ever read. In Spoolman mode LayerDeck writes to your Spoolman (usage and location) and nothing else. Spoolman has no login of its own, so anyone who can reach it on your network can already change it.

## Run with Docker

The image is on the GitHub Container Registry and works on both Intel/AMD (amd64) and ARM (arm64) machines,
including most NAS boxes and Raspberry Pis.

```sh
docker run -d --name layerdeck --restart unless-stopped \
  -p 8080:8080 -v layerdeck-data:/data -e TZ=Europe/London \
  ghcr.io/rupokify/layerdeck:latest
```

Open <http://localhost:8080> (or the NAS address). The first time, you create a login, then add your printer by its
address. LayerDeck reads the printer's history and shows its progress.

Or with Docker Compose: copy [docker-compose.yml](docker-compose.yml), set your time zone, then run `docker compose up -d`.

Use a version tag such as `ghcr.io/rupokify/layerdeck:0.1.0` instead of `latest` if you want updates to be your choice.
To update, run `docker pull` (or `docker compose pull`) and start the container again. Your data lives in the
`/data` volume, so it stays.

The container must be able to reach each printer's address on your network.
To build the image yourself instead, run `docker build -t layerdeck .` and use `layerdeck` as the image name.

## Run with Python

```sh
python3 -m venv .venv && . .venv/bin/activate
pip install .
layerdeck --port 8080 --data-dir ./data
```

## First run and several printers

1. **Create your login** (see [Login](#login)).
2. **Add your printer:** a name and its address (find it in the Qidi Maker app, or on the printer's screen under
   Settings, Network). *Test connection* shows what was found before anything is saved.
3. **Import:** the history is read newest first, with a progress screen. You can open the dashboard at any time and it
   keeps filling in. If the printer stops answering, what was imported is kept and the import carries on once it is back.

Add more printers from *Add printer* in the sidebar. *All printers* shows every printer's status, combined totals and
recent prints. Each printer has its own overview, prints and Advanced page.

**Changing printers later:** every card on *All printers* has a pencil button, and the sidebar has a *Manage* link.
*Manage printers* lists them all, and *Edit* opens a printer's name, address, colour and recording switch. Changing the
address reconnects to the new one. *Remove this printer* asks you to type its name first, and deletes its saved history
from this app (never anything on the printer). Recording can also be switched on the printer's own Advanced page.

To skip the welcome screen (for example in Docker), set `LAYERDECK_PRINTER` to the first printer's address.

## Settings

| Environment variable | Flag | Default | |
|---|---|---|---|
| `LAYERDECK_PRINTER` | `--printer` | *(none)* | Optional: the first printer, as `host`, `host:port` or a URL. It only applies when no printers exist yet. Moonraker is assumed on port 7125 and the camera on port 80. |
| `LAYERDECK_PORT` | `--port` | `8080` | Port the dashboard listens on. |
| `LAYERDECK_HOST` | `--host` | `0.0.0.0` | Interface to listen on. |
| `LAYERDECK_DATA_DIR` | `--data-dir` | `./data` (`/data` in Docker) | Where the database and cached model previews are kept. |
| `LAYERDECK_USERNAME` | | `admin` | User name to create when `LAYERDECK_PASSWORD` is set. |
| `LAYERDECK_PASSWORD` | | *(unset)* | Creates the account (or resets its password) each time the app starts. Skips the login setup screen. |
| `LAYERDECK_AUTH` | `--no-auth` | `on` | Set to `off` to turn the login off, only on a network you fully trust. |

Recording is set per printer, and price per kg and currency for everything, in the dashboard (Advanced page).

## Notes

- Don't expose the dashboard to the internet without HTTPS in front of it (a reverse proxy such as Caddy or Nginx Proxy Manager). The login protects the page, but passwords and cookies travel in plain text over plain HTTP.
- Weights: the slicer's own estimate is used when the printer has one. "Extruded" grams are the filament length the printer measured, converted with the slicer's length-to-weight ratio, so they differ a few percent from the estimate.
- Each open camera view holds one stream open on the printer, which has limited memory. Close the Camera tab when you are not watching.
- Model previews are cached in the data folder, so the dashboard opens quickly and keeps working when a printer is off.
- Upgrading from the single-printer version is automatic: your history becomes the first printer (named "Printer"; rename it in Advanced).

## Login

- **First run:** the dashboard shows *Create your login*. Whoever opens it first creates the account, so do this on a
  trusted network. To skip that screen, start the app with `LAYERDECK_PASSWORD` (and optionally `LAYERDECK_USERNAME`).
- **Forgot the password:** set `LAYERDECK_PASSWORD` to a new one and restart. The old password and all sessions stop working.
- **Change the password or sign out:** Advanced page, *Account*. Changing the password signs out every other device.
- **How it works:** one account. The password is stored only as a salted scrypt hash. A sign-in lasts 14 days and
  lives in an HttpOnly, SameSite cookie. Five wrong passwords from one address lock sign-in from it for 5 minutes.
  Everything under `/api` (including the camera and timelapse videos) needs a sign-in, except `/api/health`.
- **Behind a reverse proxy:** see [HTTPS and remote access](#https-and-remote-access).

## HTTPS and remote access

LayerDeck speaks plain HTTP. That is fine on your home network. If you want to open it from outside your home, or just
want a padlock, put it behind a reverse proxy that handles HTTPS.

- **Don't forward port 8080 from your router straight to the internet.** A VPN such as WireGuard or Tailscale is the
  safest way to reach it away from home: you connect to your home network, then use the normal address.
- If you do expose it, use HTTPS and a strong password. Anyone who gets in can see your prints and camera (but can't change anything on the printer).

A reverse proxy needs to do two things for LayerDeck: pass on the **original `Host` header** (the app refuses
sign-ins and changes that come from a different site name) and send **`X-Forwarded-Proto: https`** (so the sign-in cookie
gets the `Secure` flag). Once you use HTTPS, always open the HTTPS address: the cookie isn't sent over plain HTTP.

**Caddy** (gets and renews certificates by itself for a public domain name). Caddy sends both headers for you:

```
layerdeck.example.com {
    reverse_proxy 127.0.0.1:8080
}
```

For a name that only works inside your home, add `tls internal` inside the braces. Caddy then makes its own certificate,
which your browser will ask you to trust.

**nginx** (you add the certificate yourself, for example with Let's Encrypt):

```nginx
server {
    listen 443 ssl;
    server_name layerdeck.example.com;
    # ssl_certificate and ssl_certificate_key go here

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_set_header Host $http_host;
        proxy_set_header X-Forwarded-Proto https;
    }

    # the live camera is a long-running stream
    location /api/camera/stream {
        proxy_pass http://127.0.0.1:8080;
        proxy_set_header Host $http_host;
        proxy_set_header X-Forwarded-Proto https;
        proxy_buffering off;
        proxy_read_timeout 1h;
    }
}
```

If the proxy runs in Docker too, use the container name (for example `layerdeck:8080`) instead of `127.0.0.1:8080`
and put both containers on the same Docker network.

Notes:
- LayerDeck counts wrong passwords per address. Behind a proxy every visitor shares the proxy's address, so five wrong
  passwords from anyone lock sign-in for everyone for 5 minutes. For personal use that is fine.
- To check it works, sign in over HTTPS, then look at the `ld_session` cookie in your browser's developer tools: it should say `Secure`.

## Development

```sh
pip install -e ".[dev]"
pytest
```

The dashboard is plain HTML, CSS and JavaScript in `src/layerdeck/static` (no build step).

## License

LayerDeck is licensed under [Creative Commons Attribution-NonCommercial-NoDerivatives 4.0 International (CC BY-NC-ND 4.0)](https://creativecommons.org/licenses/by-nc-nd/4.0/). The full text is in [LICENSE](LICENSE).

In short: you may use and share it with credit and for non-commercial purposes, but you may not distribute modified versions or use it commercially. This is not an open-source licence.
