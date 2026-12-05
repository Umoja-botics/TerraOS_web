import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ReportEntity } from './report.entity';

@Injectable()
export class ReportsService {
  constructor(
    @InjectRepository(ReportEntity)
    private repo: Repository<ReportEntity>,
  ) {}

  findAll(): Promise<ReportEntity[]> {
    return this.repo.find();
  }

  findByMission(missionId: string): Promise<ReportEntity[]> {
    return this.repo.findBy({ missionId });
  }

  async findById(id: string): Promise<ReportEntity> {
    const report = await this.repo.findOneBy({ id });
    if (!report) throw new NotFoundException(`Report ${id} not found`);
    return report;
  }

  /** Rapport au format d'ingestion (snake_case) : bridges HTTP et lien MQTT. */
  ingest(body: Record<string, unknown>): Promise<ReportEntity> {
    return this.create({
      reportId: body['report_id'] as string,
      missionId: body['mission_id'] as string,
      name: body['name'] as string,
      navMode: body['nav_mode'] as string,
      startedAt: body['started_at'] ? new Date(body['started_at'] as string) : null,
      endedAt: body['ended_at'] ? new Date(body['ended_at'] as string) : null,
      durationS: (body['duration_s'] as number) ?? 0,
      status: body['status'] as string,
      totalWp: (body['total_wp'] as number) ?? 0,
      completedWp: (body['completed_wp'] as number) ?? 0,
      distanceM: (body['distance_m'] as number) ?? 0,
      gpsTrace: (body['gps_trace'] as []) ?? [],
      events: (body['events'] as []) ?? [],
      faultHistory: (body['fault_history'] as []) ?? [],
    });
  }

  create(data: Partial<ReportEntity>): Promise<ReportEntity> {
    return this.repo.save(this.repo.create(data));
  }

  async delete(id: string): Promise<void> {
    const report = await this.findById(id);
    await this.repo.remove(report);
  }
}
