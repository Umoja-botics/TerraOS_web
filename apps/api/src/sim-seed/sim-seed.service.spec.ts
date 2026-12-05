import { SimSeedService, DEMO_IDS } from './sim-seed.service';

function setup(existing: Record<string, object> = {}, env: Record<string, string> = {}) {
  const robots = {
    findOneBy: jest.fn(({ id }: { id: string }) => Promise.resolve(existing[id] ?? null)),
    save: jest.fn().mockResolvedValue({}),
    update: jest.fn().mockResolvedValue({}),
  };
  const config = { get: (k: string) => env[k] };
  const service = new SimSeedService(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    robots as any, {} as any, {} as any, {} as any, config as any,
  );
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const seedRobots = () => (service as any).seedRobots() as Promise<void>;
  return { robots, seedRobots };
}

describe('SimSeedService — flotte de démo MQTT', () => {
  it('crée les 3 simulateurs dans une même flotte, un agent chacun, sans bridge HTTP', async () => {
    const { robots, seedRobots } = setup();
    await seedRobots();
    const saved = robots.save.mock.calls.map(([r]) => [r.id, r.mqttFleet, r.mqttAgent, r.bridgeUrl, r.isSimulated]);
    expect(saved).toEqual([
      [DEMO_IDS.ugv, 'demo', 'ugv', null, true],
      [DEMO_IDS.cart, 'demo', 'brouette', null, true],
      [DEMO_IDS.drone, 'demo', 'drone', null, true],
    ]);
  });

  it('migre un robot de démo HTTP existant vers MQTT (flotte configurable)', async () => {
    const legacy = { id: DEMO_IDS.ugv, bridgeUrl: 'http://sim-ugv:8200', mqttFleet: null, mqttAgent: null, isSimulated: true };
    const { robots, seedRobots } = setup({ [DEMO_IDS.ugv]: legacy }, { SIM_MQTT_FLEET: 'salon' });
    await seedRobots();
    expect(robots.update).toHaveBeenCalledWith(DEMO_IDS.ugv,
      { mqttFleet: 'salon', mqttAgent: 'ugv', bridgeUrl: null, isSimulated: true });
  });

  it('ne touche pas un robot déjà à jour', async () => {
    const ok = { mqttFleet: 'demo', bridgeUrl: null, isSimulated: true };
    const { robots, seedRobots } = setup({
      [DEMO_IDS.ugv]: { ...ok, mqttAgent: 'ugv' },
      [DEMO_IDS.cart]: { ...ok, mqttAgent: 'brouette' },
      [DEMO_IDS.drone]: { ...ok, mqttAgent: 'drone' },
    });
    await seedRobots();
    expect(robots.update).not.toHaveBeenCalled();
    expect(robots.save).not.toHaveBeenCalled();
  });
});
