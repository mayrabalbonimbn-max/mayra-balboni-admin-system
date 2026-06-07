#!/bin/bash

# ============================================
# Script de Instalação Completa - Portfólio CRM
# ============================================
# Este script instala todo o sistema em um VPS novo
# Inclui: Node.js, PostgreSQL, Nginx, e configuração completa
# ============================================

set -e  # Exit on any error

# Cores para output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Variáveis configuráveis
DB_NAME="may"
DB_USER="may"
DB_PASS="${DB_PASS:-CHANGE_ME_STRONG_DB_PASSWORD}"
DB_PORT="5432"
JWT_SECRET="${JWT_SECRET:-CHANGE_ME_STRONG_JWT_SECRET}"
APP_PORT="3001"
FRONTEND_PORT="8085"
DOMAIN="localhost"

# Funções de log
log_info() {
    echo -e "${BLUE}[INFO]${NC} $1"
}

log_success() {
    echo -e "${GREEN}[SUCCESS]${NC} $1"
}

log_warning() {
    echo -e "${YELLOW}[WARNING]${NC} $1"
}

log_error() {
    echo -e "${RED}[ERROR]${NC} $1"
}

# ============================================
# 1. ATUALIZAR SISTEMA
# ============================================
# log_info "Atualizando sistema..."
# apt-get update -y
# apt-get upgrade -y
# log_success "Sistema atualizado!"

# ============================================
# 2. INSTALAR DEPENDÊNCIAS BÁSICAS
# ============================================
# log_info "Instalando dependências básicas..."
# apt-get install -y \
#     curl \
#     wget \
#     git \
#     build-essential \
#     software-properties-common \
#     apt-transport-https \
#     ca-certificates \
#     gnupg \
#     lsb-release \
#     nginx \
#     postgresql \
#     postgresql-contrib \
#     ufw \
#     certbot \
#     python3-certbot-nginx

# log_success "Dependências básicas instaladas!"

# ============================================
# 3. INSTALAR NODE.JS E BUN
# ============================================
# log_info "Instalando Node.js 20 LTS..."
# curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
# apt-get install -y nodejs

# log_info "Instalando Bun..."
# curl -fsSL https://bun.sh/install | bash
# export PATH="$HOME/.bun/bin:$PATH"
# echo 'export PATH="$HOME/.bun/bin:$PATH"' >> ~/.bashrc

# log_success "Node.js $(node --version) e Bun instalados!"

# ============================================
# 4. CONFIGURAR POSTGRESQL
# ============================================
# log_info "Configurando PostgreSQL..."
# systemctl start postgresql
# systemctl enable postgresql
# su - postgres <<EOF
# psql -c "CREATE USER $DB_USER WITH PASSWORD '$DB_PASS';" 2>/dev/null || echo "Usuário já existe"
# psql -c "CREATE DATABASE $DB_NAME OWNER $DB_USER;" 2>/dev/null || echo "Banco já existe"
# psql -c "GRANT ALL PRIVILEGES ON DATABASE $DB_NAME TO $DB_USER;"
# EOF
# PG_HBA=$(find /etc/postgresql -name "pg_hba.conf" | head -1)
# if [ -f "$PG_HBA" ]; then
#     cp "$PG_HBA" "${PG_HBA}.backup"
#     sed -i 's/scram-sha-256/trust/g' "$PG_HBA"
#     sed -i 's/peer/trust/g' "$PG_HBA"
#     systemctl restart postgresql
# fi
# log_success "PostgreSQL configurado!"

# ============================================
# 5. CLONAR REPOSITÓRIO
# ============================================
log_info "Usando diretório atual para instalação..."
INSTALL_DIR="/opt/portt-main"
# if [ -d "$INSTALL_DIR" ]; then
#     log_warning "Diretório $INSTALL_DIR já existe. Removendo..."
#     rm -rf "$INSTALL_DIR"
# fi

# git clone https://github.com/cursejon13/portt.git "$INSTALL_DIR"
cd "$INSTALL_DIR"

log_success "Diretório configurado: $INSTALL_DIR"

# ============================================
# 6. RESTAURAR BACKUP DO BANCO DE DADOS
# ============================================
# log_info "Restaurando backup do banco de dados..."
# if [ -f "$INSTALL_DIR/database_backup.sql" ]; then
#     export PGPASSWORD="$DB_PASS"
#     pg_restore -h localhost -U "$DB_USER" -d "$DB_NAME" --clean --if-exists "$INSTALL_DIR/database_backup.sql" 2>/dev/null || \
#     pg_restore -h localhost -U "$DB_USER" -d "$DB_NAME" "$INSTALL_DIR/database_backup.sql" || true
#     log_success "Backup do banco restaurado (com avisos ignorados)!"
# else
#     log_warning "Arquivo de backup não encontrado. Criando banco vazio..."
# fi

# ============================================
# 7. CONFIGURAR VARIÁVEIS DE AMBIENTE
# ============================================
log_info "Configurando variáveis de ambiente..."

# Backend .env
cat > "$INSTALL_DIR/server/.env" <<EOF
DATABASE_URL="postgresql://$DB_USER:$DB_PASS@localhost:$DB_PORT/$DB_NAME?schema=public"
JWT_SECRET="$JWT_SECRET"
PORT=$APP_PORT
EOF

# Frontend .env
cat > "$INSTALL_DIR/.env" <<EOF
VITE_API_URL=http://localhost:$APP_PORT/api
EOF

log_success "Variáveis de ambiente configuradas!"

# ============================================
# 8. INSTALAR DEPENDÊNCIAS DO PROJETO
# ============================================
# log_info "Instalando dependências do backend..."
# cd "$INSTALL_DIR/server"
# npm install

# log_info "Gerando cliente Prisma..."
# npx prisma generate

# log_info "Pulando migrações Prisma (banco já restaurado)..."
# # npx prisma migrate deploy 2>/dev/null || npx prisma migrate dev --name init

# log_info "Instalando dependências do frontend..."
# cd "$INSTALL_DIR"
# npm install

# log_success "Dependências instaladas!"

# # ============================================
# # 9. BUILD DO PROJETO
# # ============================================
# log_info "Fazendo build do frontend..."
# cd "$INSTALL_DIR"
# npm run build

log_info "Fazendo build do backend..."
cd "$INSTALL_DIR/server"
npm run build

log_success "Build concluído!"

# ============================================
# 10. CONFIGURAR NGINX
# ============================================
log_info "Configurando Nginx..."

cat > /etc/nginx/sites-available/mayrabalboni <<'EOF'
server {
    listen 8085;
    server_name _;

    # Frontend
    location / {
        root /opt/portfolio/dist;
        try_files $uri $uri/ /index.html;
        index index.html;
    }

    # API Backend
    location /api {
        proxy_pass http://localhost:3001;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;
    }

    # Uploads
    location /uploads {
        alias /opt/portfolio/server/uploads;
        try_files $uri =404;
    }
}
EOF

# Remover default e ativar configuração
rm -f /etc/nginx/sites-enabled/default
ln -sf /etc/nginx/sites-available/mayrabalboni /etc/nginx/sites-enabled/mayrabalboni
rm -f /etc/nginx/sites-enabled/portfolio

nginx -t
systemctl restart nginx
systemctl enable nginx

log_success "Nginx configurado!"

# ============================================
# 11. CONFIGURAR FIREWALL
# ============================================
log_info "Configurando firewall..."
ufw default deny incoming
ufw default allow outgoing
ufw allow 22/tcp    # SSH
ufw allow 80/tcp    # HTTP
ufw allow 443/tcp   # HTTPS
ufw --force enable

log_success "Firewall configurado!"

# ============================================
# 12. CRIAR SERVIÇOS SYSTEMD
# ============================================
log_info "Criando serviços systemd..."

# Serviço do Backend
cat > /etc/systemd/system/portfolio-backend.service <<EOF
[Unit]
Description=Portfolio Backend API
After=network.target postgresql.service

[Service]
Type=simple
User=root
WorkingDirectory=/opt/portfolio/server
Environment=NODE_ENV=production
Environment=PORT=3001
ExecStart=/usr/bin/node dist/index.js
Restart=always
RestartSec=10

[Install]
WantedBy=multi-user.target
EOF

# Recarregar systemd
systemctl daemon-reload

# Iniciar e habilitar serviço
systemctl start portfolio-backend
systemctl enable portfolio-backend

log_success "Serviços systemd criados!"

# ============================================
# 13. CONFIGURAR PERMISSÕES
# ============================================
log_info "Configurando permissões..."
mkdir -p "$INSTALL_DIR/server/uploads"
chmod -R 755 "$INSTALL_DIR/server/uploads"
chown -R www-data:www-data "$INSTALL_DIR/dist" 2>/dev/null || true

log_success "Permissões configuradas!"

# ============================================
# 14. VERIFICAÇÃO FINAL
# ============================================
log_info "Verificando instalação..."

# Verificar serviços
SERVICES=("postgresql" "nginx" "portfolio-backend")
for service in "${SERVICES[@]}"; do
    if systemctl is-active --quiet "$service"; then
        log_success "Serviço $service está rodando"
    else
        log_error "Serviço $service NÃO está rodando"
    fi
done

# Verificar portas
if netstat -tuln | grep -q ":3001"; then
    log_success "Backend rodando na porta 3001"
else
    log_warning "Backend pode não estar rodando na porta 3001"
fi

echo ""
echo "=========================================="
echo -e "${GREEN}INSTALAÇÃO CONCLUÍDA!${NC}"
echo "=========================================="
echo ""
echo "Acesse o sistema:"
echo "  - Frontend: http://seu-ip/"
echo "  - API: http://seu-ip/api"
echo ""
echo "Para ver logs do backend:"
echo "  journalctl -u portfolio-backend -f"
echo ""
echo "Para reiniciar serviços:"
echo "  systemctl restart portfolio-backend"
echo "  systemctl restart nginx"
echo ""
echo "Para configurar SSL com Certbot:"
echo "  certbot --nginx -d seu-dominio.com"
echo ""
