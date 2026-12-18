import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/types/database';
import { DEFAULT_WEIGH_LABEL, normalizeWeighLabel, WEIGH_LABEL_KEY, type WeighLabelSettings } from './label-settings';

// 생선 라벨 설정 읽기(서버). 저장된 값이 없거나 읽지 못하면 기본값(실기에서 확인한 모양)을 쓴다.
export async function loadWeighLabel(supabase: SupabaseClient<Database>): Promise<WeighLabelSettings> {
  const { data } = await supabase.from('app_settings').select('value').eq('key', WEIGH_LABEL_KEY).maybeSingle();
  return data ? normalizeWeighLabel(data.value) : DEFAULT_WEIGH_LABEL;
}
