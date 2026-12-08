'use strict';
const JSZip = require('jszip');

// A controlled transport witness: change only the storage of the numeric X
// coordinates, leaving the original graph and all summary observations intact.
async function temporalSummaryFixture(bytes, unit, mutate = () => {}){
  const zip = await JSZip.loadAsync(bytes);
  const doc = JSON.parse(await zip.file('document.json').async('string'));
  doc.formatVersion = '1-4-1';
  const sheetMember = 'data/sheets/' + doc.sheets.data[0] + '/sheet.json';
  const sheet = JSON.parse(await zip.file(sheetMember).async('string'));
  const table = sheet.table;
  table.xDataSetFormat = 'timeSpan';
  delete sheet.dateTimeConversion;
  const member = 'data/sets/' + table.xDataSet + '.json';
  const x = JSON.parse(await zip.file(member).async('string'));
  x.format = 'timeSpan';
  x.attributes = ['DS_ATTR_X'];
  x.dateTimeConversion = {units:unit, flags:unit==='Days'?['ZERO_DATE','AUTO_UNITS']:['ZERO_DATE'],zeroDate:'2025-03-16 00:00:00'};
  const replicate = x.replicates[0];
  replicate.valueType = 'timespan';
  delete replicate.commonAttributes;
  delete replicate.cellAttributes;
  delete x.commonAttributes;
  mutate(x);
  const csvMember = 'data/tables/' + table.uid + '/data.csv';
  const csv = (await zip.file(csvMember).async('string')).replace(/^(\d+(?:\.\d+)?)(?=,)/gm,
    value=>String(Number(value)*(unit==='Days'?24:1))+':00:00');
  zip.file('document.json', JSON.stringify(doc));
  zip.file(sheetMember, JSON.stringify(sheet));
  zip.file(member, JSON.stringify(x));
  zip.file(csvMember, csv);
  return zip.generateAsync({type:'uint8array'});
}
module.exports = {temporalSummaryFixture};
