// Explicit local snapshots, not negotiated settings or reliability estimates.
import {isLinkKind} from './reliability-research.mjs';
export const PROFILE_KEY='whisper-research-direction-v1';
export const validDirection=d=>d==='a-to-b'||d==='b-to-a';
export function directionSnapshot(report,direction){
  if(!validDirection(direction)||!isLinkKind(report?.kind)||report.type!=='ultrasonic-reliability-trial'||report.conflictingTokens||report.timelineComparison?.status!=='continuous'||!Array.isArray(report.rows)||!report.rows.length)return null;
  const matched=report.rows.filter(r=>r.crcValid&&(r.raw?.verified===true||r.calibrated?.verified===true)).length;
  if(!matched||matched!==report.crcValidFrames||!/^[0-9a-f]{16}$/.test(report.expectedToken??'')||report.rows.length!==report.expectedFrames)return null;
  return {direction,kind:report.kind,symbolMs:report.symbolMs,expectedFrames:report.expectedFrames,matchedFrames:matched,deliveryRate:matched/report.expectedFrames,rawValidation:report.summary?.[0]?.rawValidation??null,calibratedValidation:report.summary?.[0]?.calibratedValidation??null,savedAt:new Date().toISOString(),qualification:'Last explicitly saved token-matched run; not a reliability estimate or automatic recommendation.'};
}
export function readDirectionProfiles(storage){try{const x=JSON.parse(storage.getItem(PROFILE_KEY)??'{}');if(!x||typeof x!=='object'||Array.isArray(x))return {};return Object.fromEntries(Object.entries(x).filter(([k,v])=>validDirection(v?.direction)&&isLinkKind(v?.kind)&&k===`${v.direction}/${v.kind}`&&Number.isInteger(v.matchedFrames)&&Number.isInteger(v.expectedFrames)&&v.matchedFrames>0&&v.matchedFrames<=v.expectedFrames));}catch{return {};}}
export function saveDirectionProfile(storage,report,direction){const snapshot=directionSnapshot(report,direction);if(!snapshot)throw Error('Use a labeled, token-matched, continuous link recording without conflicts.');const profiles=readDirectionProfiles(storage);profiles[`${direction}/${snapshot.kind}`]=snapshot;storage.setItem(PROFILE_KEY,JSON.stringify(profiles));return snapshot;}
