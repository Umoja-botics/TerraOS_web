# TerraOS — Documentation

> Ground Control Station pour robots autonomes outdoor — UMOJA Robotics

## Fichiers

| Document | Contenu |
|---|---|
| [architecture.md](architecture.md) | Vue d'ensemble, composants, stack technique, RBAC, variables d'environnement |
| [data-flow.md](data-flow.md) | Flux de données (télémétrie, commandes, mission), diagrammes Mermaid, cycle de vie mission, événements WebSocket |
| [sequence-diagrams.md](sequence-diagrams.md) | Diagrammes de séquence : auth, connexion WS, démarrage mission, pause/reprise, téléop, E-STOP, STANDBY, récupération session |
| [api-reference.md](api-reference.md) | Référence complète REST API + WebSocket (endpoints, payloads, rôles, enums) |
| [robot-link.md](robot-link.md) | Lien MQTT natif API ↔ robots : contrat de topics, configuration, transition depuis les bridges HTTP |
| [bridge.md](bridge.md) | terra-bridge : launch args, topics ROS2 souscrits/publiés, topics MQTT, endpoints HTTP |
| [database.md](database.md) | Schéma DB : entités, colonnes, robots enregistrés |
| [deployment.md](deployment.md) | Build, lancement dev/prod, hébergement cloud gratuit, CI/CD GitHub |
