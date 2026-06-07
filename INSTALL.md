# Guia de Instalação - Portfólio CRM

Este guia explica como instalar o sistema completo em um VPS novo.

## Requisitos Mínimos

- **SO**: Ubuntu 22.04 LTS ou superior
- **RAM**: 2GB mínimo (4GB recomendado)
- **Disco**: 20GB mínimo
- **CPU**: 1 vCPU mínimo

## Instalação Automática (Recomendado)

1. **Acesse seu VPS como root:**
   ```bash
   ssh root@seu-ip-vps
   ```

2. **Baixe e execute o script de instalação:**
   ```bash
   curl -fsSL https://raw.githubusercontent.com/cursejon13/portt/main/install.sh | bash
   ```

   Ou manualmente:
   ```bash
   # Clone o repositório
   git clone https://github.com/cursejon13/portt.git /opt/portfolio
   cd /opt/portfolio
   
   # Execute o instalador
   chmod +x install.sh
   ./install.sh
   ```

3. **Após a instalação:**
   - Acesse: `http://seu-ip-vps/`
   - Crie o usuário admin inicial com senha forte antes do primeiro acesso.

## Instalação Manual

Se preferir instalar manualmente:

### 1. Instalar Dependências

```bash
# Atualizar sistema
apt update && apt upgrade -y

# Instalar Node.js 20
curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
apt install -y nodejs

# Instalar Bun
curl -fsSL https://bun.sh/install | bash

# Instalar PostgreSQL
apt install -y postgresql postgresql-contrib

# Instalar Nginx
apt install -y nginx
```

### 2. Configurar Banco de Dados

```bash
# Iniciar PostgreSQL
systemctl start postgresql
systemctl enable postgresql

# Criar usuário e banco
su - postgres
psql -c "CREATE USER mayra_app WITH PASSWORD '<SENHA_FORTE_DO_BANCO>';"
psql -c "CREATE DATABASE mayra_app OWNER mayra_app;"
psql -c "GRANT ALL PRIVILEGES ON DATABASE mayra_app TO mayra_app;"
exit

# Restaurar backup
pg_restore -h localhost -U mayra_app -d mayra_app database_backup.sql
```

### 3. Configurar Aplicação

```bash
# Clonar repositório
git clone https://github.com/cursejon13/portt.git /opt/portfolio
cd /opt/portfolio

# Configurar variáveis de ambiente
cat > server/.env <<EOF
DATABASE_URL="postgresql://mayra_app:<SENHA_FORTE_DO_BANCO>@localhost:5432/mayra_app?schema=public"
JWT_SECRET="<JWT_SECRET_FORTE_E_ALEATORIO>"
PORT=3001
EOF

# Instalar dependências backend
cd server
npm install
npx prisma generate
npx prisma migrate deploy
npm run build

# Instalar dependências frontend
cd ..
npm install
npm run build
```

### 4. Configurar Nginx

```bash
cat > /etc/nginx/sites-available/portfolio <<'EOF'
server {
    listen 80;
    server_name _;

    location / {
        root /opt/portfolio/dist;
        try_files $uri $uri/ /index.html;
    }

    location /api {
        proxy_pass http://localhost:3001;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
    }

    location /uploads {
        alias /opt/portfolio/server/uploads;
    }
}
EOF

ln -s /etc/nginx/sites-available/portfolio /etc/nginx/sites-enabled/
rm /etc/nginx/sites-enabled/default
nginx -t
systemctl restart nginx
```

### 5. Configurar Serviço Systemd

```bash
cat > /etc/systemd/system/portfolio-backend.service <<EOF
[Unit]
Description=Portfolio Backend
After=network.target

[Service]
Type=simple
User=root
WorkingDirectory=/opt/portfolio/server
ExecStart=/usr/bin/node dist/index.js
Restart=always

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl start portfolio-backend
systemctl enable portfolio-backend
```

## Configurar SSL (HTTPS)

```bash
# Instalar certbot
certbot --nginx -d seu-dominio.com -d www.seu-dominio.com

# Renovação automática já vem configurada
```

## Comandos Úteis

```bash
# Ver logs do backend
journalctl -u portfolio-backend -f

# Reiniciar serviços
systemctl restart portfolio-backend
systemctl restart nginx

# Atualizar código (pull + rebuild)
cd /opt/portfolio
git pull
npm run build
cd server && npm run build
systemctl restart portfolio-backend
```

## Estrutura do Banco de Dados

O sistema utiliza PostgreSQL com as seguintes entidades principais:

- **Users**: Usuários do sistema (admin/staff)
- **Clients**: Clientes cadastrados
- **Leads**: Leads de vendas
- **Projects**: Projetos do portfólio
- **Photos**: Fotos dos projetos
- **Appointments**: Agendamentos
- **Quotes**: Orçamentos
- **Contracts**: Contratos
- **ClientGalleries**: Galerias de clientes
- **Payments**: Pagamentos

## Segurança

Após a instalação:

1. **Altere a senha padrão do admin**
2. **Configure firewall UFW:**
   ```bash
   ufw allow 22/tcp
   ufw allow 80/tcp
   ufw allow 443/tcp
   ufw enable
   ```
3. **Configure fail2ban para proteção contra brute-force**
4. **Mantenha backups regulares do banco de dados**

## Backup e Restauração

### Fazer Backup

```bash
# Backup completo
pg_dump -h localhost -U mayra_app -d mayra_app -F c -f backup_$(date +%Y%m%d).sql

# Backup apenas dados
pg_dump -h localhost -U mayra_app -d mayra_app --data-only -f backup_data.sql
```

### Restaurar Backup

```bash
# Restaurar backup
pg_restore -h localhost -U mayra_app -d mayra_app --clean backup.sql

# Ou com psql para SQL puro
psql -h localhost -U mayra_app -d mayra_app < backup.sql
```

## Suporte

Em caso de problemas, verifique:

1. Logs do backend: `journalctl -u portfolio-backend -f`
2. Logs do Nginx: `tail -f /var/log/nginx/error.log`
3. Logs do PostgreSQL: `tail -f /var/log/postgresql/postgresql-*.log`
