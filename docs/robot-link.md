# TerraOS — Lien API ↔ robots (MQTT natif)

## Pourquoi

Avant, l'API appelait un **bridge HTTP** par robot (`bridgeUrl`). Ce bridge republiait les commandes sur MQTT, et il relayait la télémétrie dans l'autre sens. Cela faisait un saut de plus, un conteneur de plus par agent, et une URL à exposer par robot.

Désormais, **l'API parle MQTT directement**. Le schéma de topics `terra/{fleet}/…` est le **contrat** entre le robot et le cloud. Intégrer un nouveau robot revient à respecter ce contrat ; aucun conteneur supplémentaire n'est nécessaire côté cloud.

```
Robot (Faucon)                                          Cloud (TerraOS)
ROS2 ⇄ agv_bridge / mission_bridge ⇄ mosquitto ══MQTT══ mosquitto ⇄ terra-api ⇄ web
        (adapters, ROS ↔ MQTT)        local      bridge   VPS       (module robot-link)
```

## Choix du transport, par robot

| Robot | Transport |
|---|---|
| **Flotte MQTT** renseignée (`mqttFleet`) | MQTT natif : commandes publiées, télémétrie souscrite par l'API |
| sinon **Bridge URL** renseignée | Bridge HTTP legacy, inchangé (transition, simulateurs) |
| ni l'un ni l'autre | Non pilotable (`bridge_unavailable`) |

`mqttAgent` (`ugv` | `drone` | `brouette`) indique quel agent de la flotte ce robot représente. Le web le déduit automatiquement du type de robot.

## Configuration de l'API

| Variable | Défaut | Rôle |
|---|---|---|
| `MQTT_URL` | *(vide = désactivé)* | `mqtt://host:1883` ou `mqtts://host:8883` |
| `MQTT_USERNAME` / `MQTT_PASSWORD` | — | Identifiants de l'API sur le broker |
| `MQTT_CA_FILE` | — | CA PEM pour un broker TLS à certificat auto-signé |
| `MQTT_CLIENT_ID` | `terra-api` | Identifiant client MQTT |
| `MQTT_ROBOT_TIMEOUT_S` | `10` | Sans message pendant ce délai → robot OFFLINE |

## Contrat de topics

`{fleet}` = `MQTT_ROBOT_ID` côté Faucon. Il ne doit contenir que des lettres, des chiffres, `_` et `-` : pas de `/` ni de joker MQTT.

### Commandes (API → robot)

| Topic | Payload | QoS | Consommé par |
|---|---|---|---|
| `commands/estop` | `{"active": bool}` | 1 | agv_bridge → `/terra/ihm/estop` |
| `commands/acknowledge` | `{}` | 1 | agv_bridge → `ACKNOWLEDGE` (Mode Manager) |
| `commands/ugv/cmd_vel` | `{"linear":{"x"},"angular":{"z"}}` | 0 | agv_bridge → `/teleop/ihm/cmd_vel` |
| `commands/ugv/mode/request` | `{"type": …}` | 1 | agv_bridge → `/mode_manager/requests` |
| `commands/ugv/mode/set` | `{"mode": …}` | 1 | agv_bridge → `/mission/set_mode` |
| `commands/ugv/mission/command` | `{"cmd": START\|PAUSE\|RESUME\|CANCEL}` | 1 | agv_bridge → coordinator |
| `commands/{drone\|brouette}/mission` | `{"cmd": PAUSE\|RESUME\|CANCEL}` | 1 | drone_bridge / brouette_bridge |
| `mission/ugv` | mission unifiée `{"mission_id", "agents":[{id, task, waypoints}]}` | 1 | mission_bridge |

### Télémétrie (robot → API)

| Topic | Effet dans l'API |
|---|---|
| `telemetry/ugv/gps` · `imu` · `odom` · `datum` | Télémétrie du robot UGV (WebSocket `robot:telemetry`) |
| `telemetry/ugv/battery` · `telemetry/system/mode` | Statut (`robot:status`) |
| `telemetry/system/health` | Santé (`system:health`) + fautes du rapport |
| `telemetry/mission/status` | Mission (`mission:update`), synchronisation en base, rapport, START différé |
| `telemetry/{drone\|brouette}/status` | Carte agent sur l'UGV et sur le robot de l'agent |
| `telemetry/{drone\|brouette}/gps` | GPS du robot de l'agent (ENU converti avec le datum UGV) |
| `presence/{agent}` | Signe de vie uniquement |

**Flux optionnels, communs à tous les agents.** `{agent}` vaut `ugv`, `drone` ou `brouette`. Les simulateurs de démo les publient tous ; Faucon ne publie aujourd'hui que `gps` et `status` pour ses agents.

| Topic | Payload | Effet dans l'API |
|---|---|---|
| `telemetry/{agent}/imu` | `{roll_deg, pitch_deg, yaw_deg}` (lacet ENU) | `telemetry.imu` en radians |
| `telemetry/{agent}/odom` | `{linear_x, angular_z}` | `telemetry.velocity` |
| `telemetry/{agent}/battery` | `{percentage, voltage}` | Statut (`battery` en fraction 0..1) |
| `telemetry/{agent}/path` | `{points: [{lat, lon}]}` | `telemetry.path`, le trajet affiché sur la carte |
| `telemetry/{agent}/event` | `{type, msg, timestamp}` | Journal d'événements (`robot:event`). `type` ∈ mission, wp, ok, warn, alarm, system |
| `telemetry/{drone\|brouette}/mode` | `{mode}` | Statut de l'agent. L'UGV publie le sien sur `telemetry/system/mode` |
| `telemetry/{drone\|brouette}/health` | `{level, faults}` | Santé de l'agent. L'UGV publie la sienne sur `telemetry/system/health` |

## Comportements de sûreté

- **Aucune commande en file.** Si le broker est injoignable, la commande échoue tout de suite (`mqtt_disconnected`). Elle n'est jamais rejouée à la reconnexion : un START ou un relâchement d'e-stop périmé serait dangereux. L'attente de l'accusé broker est limitée à 3 s.
- **Saturation de la téléop** côté cloud : linéaire dans [-0,3 ; 0,5] m/s, angulaire dans ±0,8 rad/s. Le Mode Manager sature aussi : c'est une défense en profondeur.
- **START UGV différé** tant que le coordinator n'a pas accepté la mission, c'est-à-dire tant qu'il n'a pas publié un statut `IDLE` avec `total_wp > 0`. Ce comportement vient du bridge.
- **Présence** : seul l'agent qui publie est considéré comme vivant. Les messages retenus (datum) ne comptent pas. Après un silence plus long que `MQTT_ROBOT_TIMEOUT_S`, le robot passe OFFLINE.
- **Un robot `drone` ou `brouette`** refuse la téléop et les changements de mode (`unsupported_for_agent`), qui sont propres à l'UGV.

## Rapports de mission

Ils sont produits par l'API, à partir de `telemetry/mission/status`, de `telemetry/ugv/gps` et de `telemetry/system/health`. Le suivi reprend celui des bridges : trace GPS échantillonnée toutes les 2 s et au-delà de 0,3 m, fautes et événements. Quand la mission a été lancée depuis TerraOS, le rapport porte son nom.

Exception : une flotte dont tous les robots sont simulés (démo) n'a pas de rapport automatique. C'est le scénario de démo qui les génère à la fin (`DemoService`).

## Migrer un robot depuis le bridge HTTP

1. Faire pointer le mosquitto du robot vers le broker de l'API (pont mosquitto, voir le déploiement).
2. Dans **Paramètres → Robots**, renseigner la **Flotte MQTT** du robot, c'est-à-dire son `MQTT_ROBOT_ID`.
3. Vérifier dans le tableau de bord que le robot passe ONLINE et que la télémétrie arrive.
4. Arrêter ensuite le bridge HTTP de ce robot ; la Bridge URL peut rester, elle est ignorée.
