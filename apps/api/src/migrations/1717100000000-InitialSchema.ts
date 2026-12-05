import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Schéma initial Postgres (prod), généré depuis les entités.
 *
 * Jusqu'ici le schéma n'était créé que par TYPEORM_SYNCHRONIZE. En prod les
 * migrations remplacent synchronize (risque de perte de données) : il faut
 * donc une migration qui crée les tables sur une base vide.
 *
 * - Daté avant AddIsSimulatedToRobot pour s'exécuter en premier.
 * - No-op si le schéma existe déjà (base créée par synchronize) : les
 *   migrations suivantes, idempotentes, ajoutent alors ce qui manque.
 * - Postgres uniquement : SQLite (dev / embarqué) garde synchronize.
 */

export class InitialSchema1717100000000 implements MigrationInterface {
    name = 'InitialSchema1717100000000';

    public async up(queryRunner: QueryRunner): Promise<void> {
        if (queryRunner.connection.options.type !== 'postgres') return;
        if (await queryRunner.hasTable('users')) return; // schéma déjà créé par synchronize
        await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS "uuid-ossp"`);
        await queryRunner.query(`CREATE TABLE "robots" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "name" character varying NOT NULL, "type" character varying NOT NULL, "status" character varying NOT NULL DEFAULT 'OFFLINE', "bridgeUrl" text, "description" text, "lastSeen" TIMESTAMP DEFAULT now(), "config" text NOT NULL DEFAULT '{}', "isSimulated" boolean NOT NULL DEFAULT false, CONSTRAINT "PK_43f57cdb413e91d08657cb72062" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "users" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "email" character varying NOT NULL, "name" character varying NOT NULL, "passwordHash" character varying NOT NULL, "role" character varying NOT NULL DEFAULT 'VIEWER', "createdAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "UQ_97672ac88f789774dd47f7c8be3" UNIQUE ("email"), CONSTRAINT "PK_a3ffb1c0c8416b9fc6f907b7433" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "mission_reports" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "reportId" character varying, "missionId" character varying NOT NULL, "name" character varying, "navMode" character varying, "startedAt" TIMESTAMP, "endedAt" TIMESTAMP, "durationS" double precision NOT NULL DEFAULT '0', "status" character varying, "totalWp" integer NOT NULL DEFAULT '0', "completedWp" integer NOT NULL DEFAULT '0', "distanceM" double precision NOT NULL DEFAULT '0', "agents" text NOT NULL DEFAULT '[]', "pathName" text, "gpsTrace" text NOT NULL DEFAULT '[]', "events" text NOT NULL DEFAULT '[]', "faultHistory" text NOT NULL DEFAULT '[]', CONSTRAINT "PK_2cb492c00464ad66bf73d3740a2" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "plugins" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "name" character varying NOT NULL, "manifest" text NOT NULL, "enabled" boolean NOT NULL DEFAULT false, "config" text NOT NULL DEFAULT '{}', CONSTRAINT "PK_bb3d17826b76295957a253ba73e" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "paths" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "name" character varying NOT NULL, "navMode" character varying NOT NULL DEFAULT 'FOLLOW_WAYPOINTS', "waypoints" text NOT NULL DEFAULT '[]', "yamlContent" text, "createdBy" character varying NOT NULL, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_3023c8d7a50ae9c50117a94e502" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "missions" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "robotId" character varying NOT NULL, "name" character varying NOT NULL, "pathId" text, "status" character varying NOT NULL DEFAULT 'IDLE', "startedAt" TIMESTAMP, "endedAt" TIMESTAMP, "navMode" character varying, "agentsJson" text, "orchestratorUrl" text, CONSTRAINT "PK_787aebb1ac5923c9904043c6309" PRIMARY KEY ("id"))`);
    }

    public async down(): Promise<void> {
        // Volontairement non réversible : sur une base créée par synchronize,
        // up() n'a rien fait, et un revert supprimerait des données qu'il n'a
        // pas créées. Pour repartir de zéro : supprimer la base à la main.
        throw new Error('InitialSchema est irréversible (voir commentaire)');
    }
}
