import * as compatible from './modem.mjs';
import {quietModem} from './modem.mjs';
export const BANDS=Object.freeze(['quiet','compatible']);
export const validBand=b=>BANDS.includes(b);
export const bandModem=b=>{if(!validBand(b))throw Error('Invalid acoustic band');return b==='quiet'?quietModem:compatible;};
export const bandLabel=b=>b==='quiet'?'Quiet':'Compatible';
// Digital gain only, not a calibrated sound-pressure limit. No automatic escalation.
export const BAND_GAIN=Object.freeze({quiet:.20,compatible:.15});
export const availableBands=(rate,allowAudible=false)=>[...(rate>=43000?['quiet']:[]),...(allowAudible?['compatible']:[])];
