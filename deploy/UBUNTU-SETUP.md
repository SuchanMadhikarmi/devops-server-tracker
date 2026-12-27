# Ubuntu server setup (DevOps Server Tracker)

Commands here were not run on your server by the author. Try them on a test machine first.

## What you need
- Ubuntu Server 24.04 LTS (22.04 works). 1 vCPU, 2 GB RAM, 10 GB disk is enough. SSH access with sudo.
- A domain name (e.g. tracker.yourcompany.com) with a DNS "A" record pointing to the server. Needed for free HTTPS.
- Ports: open 80 and 443. Keep the app port (3000 by default) closed to the outside. Limit SSH (22) to your office IP if possible.
- Packages: nodejs 20 LTS (18 minimum), npm, nginx, certbot, python3-certbot-nginx, ufw, unzip. Optional: fail2ban, unattended-upgrades.

## Steps
1. Install packages
   curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
   sudo apt install -y nodejs nginx certbot python3-certbot-nginx ufw unzip

2. Copy and unzip the app
   sudo mkdir -p /opt/devops-server-tracker
   (upload devops-server-tracker.zip, unzip it, copy the contents of the inner folder to /opt/devops-server-tracker)
   cd /opt/devops-server-tracker && sudo npm install --omit=dev

3. Data folder and service user (data stays outside the app folder so updates never touch it)
   sudo useradd -r -s /usr/sbin/nologin tracker
   sudo mkdir -p /var/lib/devops-tracker && sudo chown tracker /var/lib/devops-tracker

4. First data (choose one)
   a) Start empty: do nothing.
   b) Try the demo: DATA_DIR=/var/lib/devops-tracker npm run demo      (then: sudo chown -R tracker /var/lib/devops-tracker)
   c) Your own list: fill templates/servers-template.xlsx, then copy it to /var/lib/devops-tracker/servers.xlsx
   Always finish with: sudo chown -R tracker /var/lib/devops-tracker
   (the app must be able to write to the whole folder, otherwise you can sign in but every save fails)

5. Run as a service
   sudo cp deploy/devops-tracker.service /etc/systemd/system/
   sudo systemctl daemon-reload && sudo systemctl enable --now devops-tracker
   sudo journalctl -u devops-tracker | grep FIRST        (shows the one-time admin password)

6. HTTPS with nginx
   Edit deploy/nginx-tracker.conf (your domain), then follow the commands in its first lines.
   After HTTPS works: add COOKIE_SECURE=1 to the Environment= line of the service file, then
   sudo systemctl daemon-reload && sudo systemctl restart devops-tracker

7. Firewall
   sudo ufw allow OpenSSH && sudo ufw allow 80,443/tcp && sudo ufw enable

8. Nightly backup
   sudo crontab -e   and add:   30 2 * * * /opt/devops-server-tracker/deploy/backup.sh
   Also copy the backups to another machine.

## Everyday
- Status: sudo systemctl status devops-tracker      Logs: sudo journalctl -u devops-tracker -f
- Restart: sudo systemctl restart devops-tracker (everyone is signed out)
- Update: replace files in /opt/devops-server-tracker, run npm install --omit=dev, restart. Data is untouched.
- Lost the only admin password: stop the service, rename /var/lib/devops-tracker/users.json, start again, read the new one-time password in the logs.
- Change the port: edit config.json or the PORT value in the service file, then update the number in the nginx file too.

## Using a custom public port (for example 336) behind nginx
- In the nginx file use `listen 336;` (plain HTTP) or the commented `listen 336 ssl;` example (HTTPS), and open it: `sudo ufw allow 336/tcp`.
- Keep `proxy_pass http://127.0.0.1:3000;` (the app's own port) and use `proxy_set_header Host $http_host;` (recommended). The app now ignores the port when it checks where a sign-in comes from, so `$host` also works with the current server.js.
- Service settings: `TRUST_PROXY=1`. If you cannot change nginx, add `ALLOWED_HOSTS=tracker.yourcompany.com:336` to the Environment= line instead.
- `COOKIE_SECURE=1` only when people use an https:// address. On plain http:// it makes the login look like it worked and then send you back to the sign-in page.
