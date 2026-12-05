import { UgvStartGate } from './ugv-start-gate';

describe('UgvStartGate', () => {
  it('diffère START tant que le coordinator n\'a pas accepté la mission', () => {
    const gate = new UgvStartGate();
    gate.onMissionLoaded();
    expect(gate.requestStart()).toBe(false);
    expect(gate.onMissionStatus('IDLE', 0)).toBe(false);
    expect(gate.onMissionStatus('IDLE', 12)).toBe(true);   // libéré une fois
    expect(gate.onMissionStatus('IDLE', 12)).toBe(false);
  });

  it('START immédiat si déjà prêt', () => {
    const gate = new UgvStartGate();
    gate.onMissionStatus('IDLE', 5);
    expect(gate.requestStart()).toBe(true);
  });

  it('un nouveau chargement invalide la disponibilité', () => {
    const gate = new UgvStartGate();
    gate.onMissionStatus('IDLE', 5);
    gate.onMissionLoaded();
    expect(gate.requestStart()).toBe(false);
  });

  it('PAUSE/CANCEL annulent le START en attente ; RUNNING aussi', () => {
    const gate = new UgvStartGate();
    gate.requestStart();
    gate.cancelPending();
    expect(gate.onMissionStatus('IDLE', 5)).toBe(false);
    gate.onMissionLoaded();
    gate.requestStart();
    expect(gate.onMissionStatus('RUNNING', 5)).toBe(false);
    expect(gate.hasPendingStart).toBe(false);
  });
});
