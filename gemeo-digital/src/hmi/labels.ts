import type { RobotState, SysState, AlarmLevel } from '../store/useTwin'

/** Cores de estado (ISA-101: cor só comunica condição; o normal é neutro). */
export const STATE_COLORS: Record<RobotState, string> = {
  OFFLINE: '#5b6470',
  IDLE: '#8f9aa6',
  MOVING: '#4fb07a',
  WORKING: '#4fb07a',
  HOMING: '#e8b52e',
  ERROR: '#e5484d',
}
export const ROBOT_STATE_LABEL: Record<RobotState, string> = {
  OFFLINE: 'Sem comunicação',
  IDLE: 'Parado',
  MOVING: 'Em movimento',
  WORKING: 'Operando',
  HOMING: 'Indo para home',
  ERROR: 'Falha',
}
export const SYS_LABEL: Record<SysState, string> = {
  OFFLINE: 'Desconectado',
  INITIALIZING: 'Inicializando',
  IDLE: 'Pronta',
  RUNNING: 'Produzindo',
  PAUSED: 'Pausada',
  ERROR: 'Falha',
  EMERGENCY: 'Emergência',
  COMPLETED: 'Veículo concluído',
}
export const SYS_COLOR: Record<SysState, string> = {
  OFFLINE: '#5b6470',
  INITIALIZING: '#e8b52e',
  IDLE: '#8f9aa6',
  RUNNING: '#4fb07a',
  PAUSED: '#e8b52e',
  ERROR: '#e5484d',
  EMERGENCY: '#ff3b30',
  COMPLETED: '#4fb07a',
}
export const LEVEL_COLOR: Record<AlarmLevel, string> = {
  INFO: '#6aa9d8',
  WARNING: '#e8b52e',
  ERROR: '#e5484d',
  CRITICAL: '#ff5a4f',
  EMERGENCY: '#ff3b30',
}
export const LEVEL_LABEL: Record<AlarmLevel, string> = {
  INFO: 'Info',
  WARNING: 'Atenção',
  ERROR: 'Erro',
  CRITICAL: 'Crítico',
  EMERGENCY: 'Emergência',
}
