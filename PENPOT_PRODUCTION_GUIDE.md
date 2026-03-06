# Penpot Production Setup Guide

## ✅ Current Status

- [x] Docker and Docker Compose installed
- [x] Penpot downloaded and configured
- [x] Penpot running locally on http://localhost:9001
- [x] Secure secret key generated

## 🔒 Production Checklist

### 1. Update docker-compose.yaml for Production

**CRITICAL SECURITY CHANGES:**

Edit `docker-compose.yaml` and modify the `x-flags` section (around line 27):

```yaml
# BEFORE (Development):
PENPOT_FLAGS: disable-email-verification enable-smtp enable-prepl-server disable-secure-session-cookies

# AFTER (Production):
PENPOT_FLAGS: enable-email-verification enable-smtp enable-prepl-server secure-session-cookies registration
```

Changes:

- ❌ Remove `disable-email-verification` → Enable email verification
- ❌ Remove `disable-secure-session-cookies` → Enable secure cookies (requires HTTPS)
- ✅ Add `registration` to allow user signups (or remove if you want admin-only registration)

### 2. Update Public URI

Change line ~29 in `docker-compose.yaml`:

```yaml
# BEFORE:
PENPOT_PUBLIC_URI: http://localhost:9001

# AFTER:
PENPOT_PUBLIC_URI: https://penpot.yourdomain.com
```

### 3. Configure Real SMTP (Email)

In `docker-compose.yaml`, update the SMTP settings (around line 173-180):

**Gmail Example:**

```yaml
PENPOT_SMTP_DEFAULT_FROM: noreply@yourdomain.com
PENPOT_SMTP_DEFAULT_REPLY_TO: support@yourdomain.com
PENPOT_SMTP_HOST: smtp.gmail.com
PENPOT_SMTP_PORT: 587
PENPOT_SMTP_USERNAME: your-email@gmail.com
PENPOT_SMTP_PASSWORD: your-app-password # Use App Password, not regular password
PENPOT_SMTP_TLS: true
PENPOT_SMTP_SSL: false
```

**Other SMTP Providers:**

- **AWS SES:** smtp.us-east-1.amazonses.com:587
- **SendGrid:** smtp.sendgrid.net:587
- **Mailgun:** smtp.mailgun.org:587
- **Microsoft 365:** smtp.office365.com:587

### 4. Secure Database Credentials

Change PostgreSQL password in `docker-compose.yaml` (around line 222):

```yaml
POSTGRES_PASSWORD: your-strong-random-password-here
```

Also update in the backend environment (around line 138):

```yaml
PENPOT_DATABASE_PASSWORD: your-strong-random-password-here
```

### 5. Set Up HTTPS

Choose one option:

#### Option A: Caddy (Recommended - Automatic SSL)

1. Install Caddy: https://caddyserver.com/docs/install
2. Use the provided `Caddyfile` (already created)
3. Update your domain in the Caddyfile
4. Run: `caddy run`

#### Option B: Nginx with Certbot

1. Install Nginx and Certbot
2. Copy `penpot-nginx.conf` to `/etc/nginx/sites-available/penpot`
3. Update domain in the config
4. Get SSL certificate: `sudo certbot --nginx -d penpot.yourdomain.com`
5. Enable site: `sudo ln -s /etc/nginx/sites-available/penpot /etc/nginx/sites-enabled/`
6. Restart: `sudo systemctl restart nginx`

#### Option C: Traefik (Already in docker-compose.yaml)

Uncomment the Traefik section in `docker-compose.yaml` (lines 65-82) and configure.

### 6. DNS Configuration

Point your domain to your server:

```
A Record: penpot.yourdomain.com → YOUR_SERVER_IP
```

Wait for DNS propagation (can take up to 48 hours, usually 5-30 minutes).

### 7. Firewall Rules

Allow these ports:

```bash
# If using Caddy/Nginx directly:
ufw allow 80/tcp    # HTTP (redirects to HTTPS)
ufw allow 443/tcp   # HTTPS

# If using Docker Compose only (no reverse proxy):
ufw allow 9001/tcp  # Penpot
```

### 8. Backup Configuration

Set up automated backups for:

1. **Database Volume:**

```bash
docker run --rm \
  -v penpot_penpot_postgres_v15:/data \
  -v $(pwd)/backups:/backup \
  alpine tar czf /backup/postgres-backup-$(date +%Y%m%d).tar.gz -C /data .
```

2. **Assets Volume:**

```bash
docker run --rm \
  -v penpot_penpot_assets:/data \
  -v $(pwd)/backups:/backup \
  alpine tar czf /backup/assets-backup-$(date +%Y%m%d).tar.gz -C /data .
```

### 9. Restart Penpot with Production Config

```bash
# Stop current instance
docker compose -p penpot -f docker-compose.yaml down

# Start with production config
docker compose -p penpot -f docker-compose.yaml up -d

# Check logs
docker compose -p penpot logs -f
```

### 10. Create First Admin User

If you disabled registration:

```bash
docker exec -ti penpot-penpot-backend-1 python3 manage.py create-profile
```

## 🔍 Monitoring & Maintenance

### Check Status

```bash
docker compose -p penpot ps
```

### View Logs

```bash
# All services
docker compose -p penpot logs -f

# Specific service
docker compose -p penpot logs -f penpot-backend
```

### Update Penpot

```bash
# Pull latest images
docker compose -f docker-compose.yaml pull

# Recreate containers
docker compose -p penpot up -d
```

### Restart Services

```bash
docker compose -p penpot restart
```

## 🆘 Troubleshooting

### Cannot access Penpot

- Check if containers are running: `docker compose -p penpot ps`
- Check logs: `docker compose -p penpot logs`
- Verify firewall allows port 443/80
- Verify DNS points to correct IP

### Email not working

- Check SMTP credentials in docker-compose.yaml
- View backend logs: `docker compose -p penpot logs penpot-backend`
- Test SMTP connection from backend container

### Database issues

- Check PostgreSQL logs: `docker compose -p penpot logs penpot-postgres`
- Verify database credentials match in all locations

## 📚 Additional Resources

- Official Docs: https://help.penpot.app/technical-guide/
- Configuration Options: https://help.penpot.app/technical-guide/configuration/
- Community Forum: https://community.penpot.app/
- GitHub: https://github.com/penpot/penpot
