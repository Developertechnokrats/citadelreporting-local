# Citadel Dashboard — Ubuntu + MySQL + Node.js Setup Guide

## What you'll have at the end
- Dashboard running at `http://YOUR_SERVER_IP:3000`
- MySQL database on the same server
- Auto-restart via PM2 (stays up after reboots)
- GHL webhook endpoint at `http://YOUR_SERVER_IP:3000/webhook/job-requisition`

---

## STEP 1 — Install MySQL on Ubuntu

```bash
sudo apt update
sudo apt install mysql-server -y
sudo mysql_secure_installation
```

When `mysql_secure_installation` asks:
- Set root password: **Yes** → choose a strong password
- Remove anonymous users: **Yes**
- Disallow root login remotely: **Yes**
- Remove test database: **Yes**
- Reload privilege tables: **Yes**

### Create the database and user

```bash
sudo mysql -u root -p
```

Then inside MySQL:

```sql
CREATE DATABASE citadel_dashboard CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE USER 'citadel_user'@'localhost' IDENTIFIED BY 'YOUR_STRONG_PASSWORD';

GRANT ALL PRIVILEGES ON citadel_dashboard.* TO 'citadel_user'@'localhost';

FLUSH PRIVILEGES;

EXIT;
```

### Run the schema

```bash
mysql -u citadel_user -p citadel_dashboard < sql/schema.sql
```

---

## STEP 2 — Install Node.js (if not already installed)

```bash
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install nodejs -y
node --version    # should show v20.x.x
npm --version
```

---

## STEP 3 — Clone your repo and install dependencies

```bash
cd /var/www
git clone https://github.com/YOUR_USERNAME/citadel-dashboard.git
cd citadel-dashboard
npm install
```

---

## STEP 4 — Create your .env file

```bash
cp .env.example .env
nano .env
```

Fill in:

```
DB_HOST=localhost
DB_PORT=3306
DB_USER=citadel_user
DB_PASSWORD=YOUR_STRONG_PASSWORD
DB_NAME=citadel_dashboard
PORT=3000
WEBHOOK_SECRET=your_random_secret_here
```

Save: `Ctrl+X` → `Y` → `Enter`

---

## STEP 5 — Run the schema

```bash
mysql -u citadel_user -p citadel_dashboard < sql/schema.sql
```

You should see:
```
Schema installed successfully
job_requisitions
job_cycles
job_status_history
import_batches
```

---

## STEP 6 — Test it runs

```bash
npm start
```

Visit `http://YOUR_SERVER_IP:3000` in your browser.
You should see the Citadel dashboard (empty, no data yet).

Press `Ctrl+C` to stop.

---

## STEP 7 — Install PM2 (keeps it running forever)

```bash
sudo npm install -g pm2

# Start the app
pm2 start src/server.js --name citadel-dashboard

# Save so it restarts after reboot
pm2 save
pm2 startup

# Copy and run the command PM2 gives you
# It looks like: sudo env PATH=... pm2 startup systemd -u ubuntu ...
```

### Useful PM2 commands

```bash
pm2 status                        # check if running
pm2 logs citadel-dashboard        # view live logs
pm2 restart citadel-dashboard     # restart after code changes
pm2 stop citadel-dashboard        # stop
```

---

## STEP 8 — Open port 3000 (if using UFW firewall)

```bash
sudo ufw allow 3000
sudo ufw status
```

---

## STEP 9 — Deploy code updates

Every time you push new code:

```bash
cd /var/www/citadel-dashboard
git pull
npm install          # only needed if package.json changed
pm2 restart citadel-dashboard
```

---

## STEP 10 — Set up GHL webhook

In GoHighLevel Workflow → Webhook action:
- **URL:** `http://YOUR_SERVER_IP:3000/webhook/job-requisition`
- **Method:** POST
- **Headers:**
  - `Content-Type: application/json`
  - `X-Webhook-Secret: your_random_secret_here`

---

## Dashboard URLs

| Page | URL |
|---|---|
| Dashboard | `http://YOUR_SERVER_IP:3000` |
| All Jobs | `http://YOUR_SERVER_IP:3000/jobs.html` |
| Region Report | `http://YOUR_SERVER_IP:3000/region-report.html` |
| Import CSV | `http://YOUR_SERVER_IP:3000/import.html` |
| Webhook endpoint | `http://YOUR_SERVER_IP:3000/webhook/job-requisition` |

---

## Optional: Use a domain name + HTTPS (recommended for production)

Install Nginx as a reverse proxy:

```bash
sudo apt install nginx -y

sudo nano /etc/nginx/sites-available/citadel
```

Paste:

```nginx
server {
    listen 80;
    server_name your-domain.com;

    client_max_body_size 50M;

    location / {
        proxy_pass http://localhost:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_cache_bypass $http_upgrade;
    }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/citadel /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl restart nginx
```

Then get a free SSL cert:

```bash
sudo apt install certbot python3-certbot-nginx -y
sudo certbot --nginx -d your-domain.com
```

Your dashboard will then be at `https://your-domain.com` with auto-renewing SSL.

---

## Troubleshooting

**Can't connect to MySQL:**
```bash
sudo systemctl status mysql
sudo systemctl start mysql
```

**App crashes on start:**
```bash
pm2 logs citadel-dashboard --lines 50
```

**Port 3000 not accessible:**
```bash
sudo ufw allow 3000
# or if on AWS/DigitalOcean: add inbound rule for port 3000 in security group
```

**Check what's listening on port 3000:**
```bash
sudo ss -tlnp | grep 3000
```
