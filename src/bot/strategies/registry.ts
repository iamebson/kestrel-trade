import type { BaseStrategy } from './base.ts';
import { CustomRuleStrategy } from './custom_rule.ts';
import { MeanReversionStrategy } from './mean_reversion.ts';
import { TrendFollowStrategy } from './trend_follow.ts';

const STRATEGY_MAP: Record<string, BaseStrategy> = {
  trend_follow: new TrendFollowStrategy(),
  mean_reversion: new MeanReversionStrategy(),
  custom_rule: new CustomRuleStrategy(),
};

export function getStrategyImpl(strategyType: string): BaseStrategy {
  const impl = STRATEGY_MAP[strategyType];
  if (!impl) {
    throw new Error(`Unsupported strategy module: ${strategyType}`);
  }
  return impl;
}

export function listStrategyDefinitions() {
  return Object.values(STRATEGY_MAP).map((s) => ({
    name: s.name,
    displayName: s.displayName,
    summary: s.summary,
    paramFields: s.paramFields,
  }));
}
