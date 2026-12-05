# TerraOS — Déploiement VPS (Hostinger) et répétition locale

On utilise **la même stack** pour la répétition en local et pour le VPS. Seuls changent l'adresse publique du broker et l'activation de Cloudflare Tunnel.

```
                 Internet
   opérateurs ──► Cloudflare (Access + Tunnel) ──► web (nginx) ──► api ──► postgres
                                                                    │
   robots ──── MQTT TLS :8883 (compte par flotte, ACL) ──► mosquitto ┘ (1883 interne)
```

| Service | Exposé | Rôle |
|---|---|---|
| `web` | `127.0.0.1:8080` | SPA + proxy `/api` et `/socket.io` vers l'API |
| `api` | non (réseau docker) | NestJS : migrations au démarrage, lien MQTT natif ([docs/robot-link.md](../../docs/robot-link.md)) |
| `postgres` | non | Base de données (volume `pgdata`) |
| `mqtt` | **8883 en TLS** | Broker Mosquitto : comptes et ACL ; le port 1883 reste interne pour l'API |
| `cloudflared` | sortant uniquement | Profil `tunnel` : publie le web sans ouvrir 80 ni 443 |

Ce qui ne passe **pas** par Cloudflare : le MQTT des robots. Cloudflare ne relaie pas le TCP brut sans offre payante, donc les robots joignent directement le port 8883 du VPS. Ce port est protégé par TLS, un mot de passe par robot et des ACL.

---

## 1. Répétition en local

Prérequis : Docker avec Compose v2, et `openssl`.

```bash
cd deploy/vps
cp .env.example .env
# Remplir POSTGRES_PASSWORD, JWT_SECRET, MQTT_API_PASSWORD (openssl rand -hex 32)
# Pour créer le premier admin : ALLOW_SEED_ADMIN=true (à remettre à false ensuite)

./scripts/gen-certs.sh                       # CA + certificat du broker (SAN localhost)
set -a; . ./.env; set +a
./scripts/mqtt-user.sh terra-api "$MQTT_API_PASSWORD"
./scripts/mqtt-user.sh terra_1               # compte du robot → note le mot de passe affiché

docker compose up -d --build
docker compose ps                            # api (healthy), mqtt, postgres (healthy), web
```

Créer le premier admin, puis remettre `ALLOW_SEED_ADMIN=false` et relancer avec `docker compose up -d` :

```bash
curl -X POST http://localhost:8080/api/v1/seed/admin -H 'content-type: application/json' \
  -d '{"email":"admin@exemple.fr","name":"Admin","password":"<8 caractères min>"}'
```

### Simuler le robot

Le dossier `robot-sim/` lance un Mosquitto **côté robot**, relié au broker en TLS, exactement comme le fera Faucon :

```bash
cd robot-sim
FLEET=terra_1 ROBOT_MQTT_PASSWORD=<mot de passe de terra_1> docker compose up -d
cd .. && docker compose logs mqtt | grep terra_1   # « New bridge connected … as terra_1-bridge »
```

1. Dans le web (http://localhost:8080), aller dans **Paramètres → Robots → Enregistrer un robot** et renseigner **Flotte MQTT = `terra_1`**.
2. Publier de la télémétrie sur le broker du robot :
   ```bash
   docker exec terraos-robot-sim-robot-broker-1 mosquitto_pub -p 1884 \
     -t terra/terra_1/telemetry/ugv/gps -m '{"latitude":48.85,"longitude":2.35,"status":2}'
   ```
   Le robot passe **ONLINE** et sa position s'affiche.
3. Observer les commandes qui arrivent au robot, puis lancer une mission ou un e-stop depuis le web :
   ```bash
   docker exec terraos-robot-sim-robot-broker-1 mosquitto_sub -p 1884 -v -t 'terra/terra_1/commands/#' -t 'terra/terra_1/mission/#'
   ```

### Brancher Faucon (simulation ROS) à la place de robot-sim

Côté Faucon, c'est le service `terra-cloud-link` (profil Compose `cloud`) qui joue le rôle de `robot-sim`. C'est un relais Mosquitto entre le broker local du robot et ce broker, et il ne modifie pas le broker du robot. Arrêter d'abord `robot-sim` (`cd robot-sim && docker compose down`), car les deux utilisent le même compte de flotte.

Dans le dépôt Faucon :

```bash
cp <TerraOS_web>/deploy/vps/mosquitto/certs/ca.crt docker/cloud/ca.crt
echo 'CLOUD_MQTT_PASSWORD=<mot de passe de terra_1>' >> docker/.env.secrets
make sim CLOUD=true          # .env.sim : CLOUD_MQTT_HOST=localhost, MQTT_ROBOT_ID=terra_1
make logs-cloud              # « Connecting bridge terraos-cloud », puis aucune erreur
```

Le robot simulé passe **ONLINE** dans le web. On peut alors lancer une mission, déclencher un e-stop et l'acquitter. Pour la configuration terrain et le dépannage, voir `docs/cloud_link.md` dans Faucon. Le contrat de topics est dans `docs/mqtt_contract.md`.

---

## 2. Mise en production sur Hostinger

### 2.1 Le VPS
- VPS KVM sous **Ubuntu 24.04**, au minimum 2 vCPU et 4 Go de RAM : les builds Node sont gourmands.
- Installer Docker :
  ```bash
  curl -fsSL https://get.docker.com | sh
  sudo usermod -aG docker $USER
  ```
- Pare-feu : n'ouvrir que SSH et MQTT TLS. Le web passe par le tunnel.
  ```bash
  sudo ufw default deny incoming && sudo ufw allow OpenSSH && sudo ufw allow 8883/tcp && sudo ufw enable
  ```
  Docker publie ses ports **en contournant ufw**. C'est pour cela que le web est lié à `127.0.0.1` (`WEB_BIND`) et que seul le port 8883 est publié sur toutes les interfaces.
- Si Hostinger propose un pare-feu dans hPanel, y appliquer les mêmes règles.

### 2.2 Nom du broker
- Créer chez Cloudflare un enregistrement DNS `mqtt.<domaine>` de type A vers l'IP du VPS, en **DNS only (nuage gris)**, puisque MQTT n'est pas proxifiable.
- Dans `.env` : `MQTT_PUBLIC_HOST=mqtt.<domaine>`, puis lancer `./scripts/gen-certs.sh`.
- On garde notre propre CA : les robots l'embarquent et ne dépendent d'aucune autorité externe. Let's Encrypt reste possible plus tard.

### 2.3 Cloudflare Tunnel et Access (web)
1. Dans Cloudflare Zero Trust, aller dans **Networks → Tunnels → Create a tunnel** (type cloudflared) et copier le **token**.
2. Ajouter un **Public hostname** : `terraos.<domaine>` → service `http://web:80`.
3. Dans **Access → Applications**, créer une application self-hosted pour `terraos.<domaine>`. Politique : e-mails autorisés, ou domaine de l'organisation.
4. Dans `.env` : `TUNNEL_TOKEN=…` et `WEB_URL=https://terraos.<domaine>`.

### 2.4 Lancement
```bash
git clone <repo> && cd TerraOS_web/deploy/vps
cp .env.example .env   # secrets de prod, MQTT_PUBLIC_HOST, WEB_URL, TUNNEL_TOKEN
./scripts/gen-certs.sh
set -a; . ./.env; set +a
./scripts/mqtt-user.sh terra-api "$MQTT_API_PASSWORD"
./scripts/mqtt-user.sh terra_1
docker compose --profile tunnel up -d --build
```

### 2.5 Exploitation
| Action | Commande |
|---|---|
| Ajouter un robot | `./scripts/mqtt-user.sh <fleet>`, puis renseigner la flotte dans le web |
| Révoquer un robot | `docker run --rm -v "$PWD/mosquitto:/w" eclipse-mosquitto:2 mosquitto_passwd -D /w/passwd <fleet>`, puis `docker compose kill -s HUP mqtt` |
| Mettre à jour | `git pull && docker compose --profile tunnel up -d --build` (les migrations s'appliquent au démarrage) |
| Logs | `docker compose logs -f api mqtt` |
| Sauvegarde de la base | `docker compose exec -T postgres pg_dump -U terraos terraos > backup_$(date +%F).sql` |

---

## Sécurité : récapitulatif
- Aucun MQTT anonyme. Un compte par flotte, et l'ACL limite chaque robot à `terra/<fleet>/…` : il publie sa télémétrie et sa présence, et lit ses commandes et ses missions.
- TLS obligatoire sur le seul port MQTT public. La clé de la CA n'est jamais montée dans le conteneur.
- Côté robot, le pont utilise `cleansession true` : une commande émise pendant une coupure est perdue plutôt que livrée en retard. L'API refuse elle-même toute commande quand le broker est injoignable.
- Ni l'API ni Postgres ne sont exposés. Le web n'est accessible que par le tunnel, derrière Cloudflare Access.
- Les secrets (`.env`, `mosquitto/passwd`, `mosquitto/certs/`) ne sont pas versionnés.
