// Kiểm lần chạy rerun làm bằng chứng cho phép hoạt động trở lại (D-04).
//
// Hàm thuần nhận SNAPSHOT đã dựng sẵn. Người gọi (main) phải đánh giá Westgard
// cho lần chạy ứng viên TRONG GIAI ĐOẠN MỚI — tức là coi chính lần chạy đó là
// mốc cắt (D-03) — rồi mới truyền verdict vào đây. Đánh giá trong giai đoạn cũ
// sẽ để chuỗi trước khắc phục (4-1s, 10x…) loại oan lần rerun.
//
// Hồ sơ IQC so với lần chạy khởi đầu. Hồ sơ nguồn khác có xét nghiệm (hiệu
// chuẩn, thiết bị, hoá chất, tín hiệu CUSUM…) có thể dùng một lần chạy QC xác
// minh: khi đó không có lần chạy khởi đầu, nên phải chạy từ ngày phát hiện trở
// đi và đủ mọi mức đang vận hành.
import type { NceMissing, NceRunKey, NceRunPoint, NceRunSnapshot } from './types';
import { compareRun, runLabel, textLength } from './format';

export interface NceRerunInput {
  testId: string;
  /** Lần chạy khởi đầu; `null` với hồ sơ không phải IQC. */
  trigger: NceRunSnapshot | null;
  /** Các lần chạy bị loại đã gắn thêm vào hồ sơ trước khi cho chạy lại. */
  repeatRejects: readonly NceRunSnapshot[];
  candidate: NceRunSnapshot;
  /** Giải thích khi lần rerun dùng lô QC khác lần chạy khởi đầu. */
  lotChangeNote: string;
  /** Mức phải có. Mặc định: các mức có mặt trong lần chạy khởi đầu. */
  requiredLevels?: readonly number[];
  /** Ngày sớm nhất được nhận (ngày phát hiện), áp dụng cả khi có lần khởi đầu. */
  notBeforeDate?: string;
  /** Lần chạy bị loại sau lần khởi đầu, trước lần rerun, chưa thuộc hồ sơ nào. */
  unattachedFailures?: readonly NceRunKey[];
  alreadyCut?: boolean;
}

export interface NceRerunResult {
  ok: boolean;
  problems: NceMissing[];
  /** Các mức dùng lô khác lần chạy khởi đầu. */
  lotChangedLevels: number[];
}

/** Ảnh chụp cũ không đánh dấu lô ngoài luồng. Dùng ngữ cảnh của điểm
 * đã đánh giá để giữ cả điểm chưa biết Mean/SD trong cùng lần chạy. */
export function nceRunMembers(snapshot: NceRunSnapshot): NceRunPoint[] {
  const contexts = new Set(snapshot.points.filter(p => p.verdict !== 'none').map(p => p.runContext));
  return snapshot.points.filter(p => p.inScope ?? (!contexts.size || contexts.has(p.runContext)));
}

/** Đối chiếu bằng chứng theo cả lần chạy. Mức đạt hoặc cảnh báo chỉ bị
 * loại theo mức khác trong đúng luồng, không ghép hai lô song song. */
export function nceRejectedRunMembers(snapshot: NceRunSnapshot) {
  const active = nceRunMembers(snapshot).filter(p => !p.voided && p.verdict !== 'none');
  const direct = active.filter(p => p.verdict === 'rej');
  return active.flatMap(point => {
    const runRejectedBy = direct.filter(p => p.runContext === point.runContext).map(p => p.level);
    return runRejectedBy.length ? [{ point, runRejectedBy }] : [];
  });
}

const levelList = (levels: readonly number[]) => levels.map((l) => `M${l}`).join(', ');

/** Lần xác minh ngoài IQC đã phải đủ mức tại thời điểm ký. Không áp
 * cấu hình mới hồi tố, kể cả khi ảnh cũ không có trường thiết kế. */
export function nceSignedLevels(snapshot: NceRunSnapshot): number[] {
  return nceRunMembers(snapshot).filter(p => !p.voided && p.verdict !== 'none').map(p => p.level);
}

/** Mọi điểm đã dùng khi ký đều là bằng chứng, kể cả mức chạy thêm.
 * Điểm thay thế cùng mức vẫn phải được người có thẩm quyền xác nhận. */
export function nceRerunChanges(signed: NceRunSnapshot, current: NceRunSnapshot, trigger: NceRunSnapshot | null): NceRunPoint[] {
  const live = new Map(nceRunMembers(current).filter(p => !p.voided).map(p => [p.pointId, p]));
  const changed = nceRunMembers(signed).filter(p => {
    if (p.voided || p.verdict === 'none') return false;
    const q = live.get(p.pointId);
    return !q || p.level !== q.level || p.lot !== q.lot || p.val !== q.val || p.mean !== q.mean || p.sd !== q.sd || p.verdict !== q.verdict;
  });
  // Lần khởi đầu được bổ sung sau khi ký có thể làm phát sinh mức
  // bắt buộc. Không để điểm nhập bù tự trở thành bằng chứng đã ký.
  if (trigger) {
    const required = new Set(nceRunMembers(trigger).map(p => p.level));
    const reviewed = new Set(nceSignedLevels(signed));
    for (const point of live.values()) {
      if (required.has(point.level) && !reviewed.has(point.level)) changed.push(point);
    }
  }
  return changed;
}

export function checkNceRerun(input: NceRerunInput): NceRerunResult {
  const { trigger, repeatRejects, candidate } = input;
  const problems: NceMissing[] = [];
  const add = (code: string, message: string) => problems.push({ code, message });

  if (candidate.testId !== input.testId) add('rerun-wrong-test', 'Lần chạy lại QC phải cùng xét nghiệm với sự cố.');

  // Phải chạy SAU mọi lần chạy bị loại của hồ sơ, so theo ngày + mã run (không
  // chỉ theo ngày), nên rerun cùng ngày nhưng trước lần hỏng cuối bị từ chối.
  const failures = trigger ? [trigger, ...repeatRejects] : [...repeatRejects];
  if (failures.length) {
    const latestFailure = failures.reduce<NceRunKey>((latest, run) => compareRun(run, latest) > 0 ? run : latest, failures[0]);
    if (compareRun(candidate, latestFailure) <= 0) add('rerun-too-early', `Lần chạy lại QC phải sau lần chạy bị loại gần nhất của hồ sơ (${runLabel(latestFailure)}).`);
  }
  if (input.notBeforeDate && candidate.date < input.notBeforeDate && !problems.some((p) => p.code === 'rerun-too-early')) {
    add('rerun-too-early', 'Lần chạy xác minh phải từ ngày phát hiện sự cố trở đi.');
  }
  // D-01: QC vẫn bị loại sau xử lý tức thời là diễn biến của cùng sự kiện, phải
  // nằm trong hồ sơ (và buộc tầng CAPA), không được bỏ ngoài rồi cho chạy lại.
  const unattached = (input.unattachedFailures ?? []).filter((run) => compareRun(run, candidate) < 0).sort(compareRun);
  if (unattached.length) {
    const next = input.alreadyCut ? 'Nếu đang chờ duyệt, trả hồ sơ về bước xử lý trước. Gắn lần chạy từ hàng chờ rồi đánh giá lại.'
      : 'Gắn vào hồ sơ này từ hàng chờ trước khi cho hoạt động trở lại.';
    add('rerun-unattached-failure', `Lần chạy ${unattached.map(runLabel).join('; ')} bị loại sau lần khởi đầu nhưng chưa gắn vào hồ sơ. ${next}`);
  }

  const failurePointIds = new Set(failures.flatMap((run) => run.points.map((point) => point.pointId)));
  if (candidate.points.some((point) => failurePointIds.has(point.pointId))) add('rerun-is-failure', 'Không dùng điểm QC gây sự cố làm bằng chứng chạy lại QC.');

  const members = nceRunMembers(candidate);
  if (members.some(point => point.voided && point.voidRequiresRerun)) {
    add('rerun-invalidated', 'Lần xác minh có điểm đã huỷ yêu cầu chạy lại. Chọn lần QC mới.');
  }
  const active = members.filter(point => !point.voided);
  const triggerPoints = trigger ? nceRunMembers(trigger) : [];
  const contexts = new Set(active.filter(point => point.verdict !== 'none').map(point => point.runContext ?? ''));
  if (contexts.size > 1) add('rerun-mixed-context', 'Các mức QC thuộc những lần chạy độc lập trùng ngày và mã. Chọn một lần chạy có đủ mức trong cùng nhóm lô.');
  const byLevel = new Map(active.map((point) => [point.level, point]));
  // Đủ mọi mức có mặt trong lần chạy khởi đầu, kể cả điểm sau đó bị huỷ: mức
  // đó đã được chạy khi sự cố xảy ra nên phải được chạy lại.
  const requiredLevels = [...new Set(input.requiredLevels ?? triggerPoints.map(point => point.level))].sort((a, b) => a - b);
  if (!requiredLevels.length) add('rerun-no-levels', 'Chưa xác định được các mức QC phải chạy lại.');
  const missingLevels = requiredLevels.filter((level) => !byLevel.has(level));
  if (missingLevels.length) add('rerun-missing-level', `Lần chạy lại QC thiếu mức ${levelList(missingLevels)} (điểm chưa nhập hoặc đã huỷ).`);

  const rejected = active.filter((point) => point.verdict === 'rej').map((point) => point.level);
  if (rejected.length) add('rerun-rejected', `Lần chạy lại QC vẫn bị loại ở mức ${levelList(rejected)}.`);
  const unassessed = active.filter((point) => point.verdict === 'none').map((point) => point.level);
  if (unassessed.length) add('rerun-unassessed', `Mức ${levelList(unassessed)} chưa có Mean/SD hợp lệ nên không đánh giá được lần chạy lại QC.`);

  const triggerLot = new Map(triggerPoints.map((point) => [point.level, point.lot]));
  const lotChangedLevels = active.filter((point) => triggerLot.has(point.level) && triggerLot.get(point.level) !== point.lot).map((point) => point.level);
  if (lotChangedLevels.length && textLength(input.lotChangeNote) < 10) {
    add('rerun-lot-change', `Lần chạy lại dùng lô QC khác ở mức ${levelList(lotChangedLevels)}. Cần giải thích bằng ít nhất 10 ký tự.`);
  }

  return { ok: !problems.length, problems, lotChangedLevels };
}

/** Lần chạy khởi đầu phải thật sự bị loại (D-14: cảnh báo không mở NCE). */
export function nceTriggerMissing(snapshot: NceRunSnapshot): NceMissing[] {
  if (!snapshot.points.length) return [{ code: 'trigger-empty', message: 'Không tìm thấy điểm QC nào trong lần chạy đã chọn.' }];
  return snapshot.points.some((point) => point.verdict === 'rej' || point.voidRequiresRerun) ? []
    : [{ code: 'trigger-not-rejected', message: 'Lần chạy này không bị loại; cảnh báo không cần lập hồ sơ NCE.' }];
}
