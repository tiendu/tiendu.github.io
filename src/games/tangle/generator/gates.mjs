// Calibrated on seeds 630000..630039, frozen before held-out selection.
// Scores are model-based, not human difficulty guarantees.
export function admit(d,m){if(m.kinds<3)return false;const e=m.effort,t=m.traceEffort;switch(d){case 'easy':return e<=.167&&t<=.14;case 'medium':return e>=.10&&e<=.45&&t>=.055&&t<=.21;case 'hard':return e>=.32&&t>=.11;case 'evil':return e>=.65&&t>=.14&&m.free<=6&&m.delayed>=4&&m.branchRate>=.15;default:return false}}
