#!/bin/bash
# Sunucuyu bir kerelik hazırlar. Ubuntu 24.04, root olarak çalıştırın:
#   bash kurulum.sh ALAN_ADI "ssh-ed25519 AAAA... github-deploy"
# ALAN_ADI yoksa IP'nin sslip.io adresini kullanın, ör: 1.2.3.4.sslip.io
set -euo pipefail
DOMAIN="${1:?Alan adı gerekli (ör: 1.2.3.4.sslip.io)}"
DEPLOY_PUBKEY="${2:?GitHub deploy public key gerekli}"

apt-get update
DEBIAN_FRONTEND=noninteractive apt-get -y upgrade
DEBIAN_FRONTEND=noninteractive apt-get -y install python3 sqlite3 rsync curl caddy ufw unattended-upgrades

# Kullanıcılar: halisaha = uygulamayı çalıştırır, deploy = GitHub'ın bağlandığı hesap
id halisaha &>/dev/null || useradd --system --home /var/lib/halisaha --shell /usr/sbin/nologin halisaha
id deploy &>/dev/null || useradd --create-home --shell /bin/bash deploy

mkdir -p /opt/halisaha /var/lib/halisaha/photos /var/backups/halisaha
chown -R deploy:deploy /opt/halisaha
chown -R halisaha:halisaha /var/lib/halisaha
chmod 750 /var/lib/halisaha /var/backups/halisaha

install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
echo "$DEPLOY_PUBKEY" > /home/deploy/.ssh/authorized_keys
chown deploy:deploy /home/deploy/.ssh/authorized_keys
chmod 600 /home/deploy/.ssh/authorized_keys

# deploy kullanıcısı sadece bu servisi yeniden başlatabilir
echo 'deploy ALL=(root) NOPASSWD: /usr/bin/systemctl restart halisaha' > /etc/sudoers.d/halisaha-deploy
chmod 440 /etc/sudoers.d/halisaha-deploy

# systemd servisi
cp "$(dirname "$0")/halisaha.service" /etc/systemd/system/halisaha.service
systemctl daemon-reload
systemctl enable halisaha

# Caddy (otomatik HTTPS)
cat > /etc/caddy/Caddyfile <<CADDY
$DOMAIN {
    encode gzip
    request_body {
        max_size 10MB
    }
    reverse_proxy 127.0.0.1:8000
}
CADDY
systemctl reload caddy || systemctl restart caddy

# Gece yedeği (03:30)
install -m 755 "$(dirname "$0")/yedekle.sh" /usr/local/bin/halisaha-yedekle
echo '30 3 * * * root /usr/local/bin/halisaha-yedekle' > /etc/cron.d/halisaha-yedek

# Güvenlik duvarı
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable

echo "Hazır. Şimdi GitHub'da bir push yapın veya Actions > 'Sunucuya deploy' > Run workflow."
echo "Site: https://$DOMAIN"
