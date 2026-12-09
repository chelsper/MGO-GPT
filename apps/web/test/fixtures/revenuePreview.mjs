import { revenueExportFixture, exportTime } from './revenueExport.mjs';
import { samePeriodEstimates } from '../../src/utils/fySamePeriod';
import { manualSavingsTotals } from '../../src/utils/manualRevenueSavings';

export function revenuePreviewFixture() {
  const {data,cashData,pledgeData,opportunityForecast,samePeriodData} = revenueExportFixture();
  data.goal.manual = {revision:'cash-one',entries:structuredClone(data.goal.fixedContributions),history:[],historyCount:0};
  Object.assign(data.savings, {revision:'savings-one',activeFiscalYear:true,totals:manualSavingsTotals(data.savings.entries),history:[],historyCount:0});
  const rows = [
    {key:'1:11',giftId:'1',name:'Fictional Split Donor',fundName:'Impact',dueDate:'2027-01-01',scheduledCents:20000000,outstandingCents:20000000,countableCents:20000000},
    {key:'2:22',giftId:'2',name:'Fictional Scholarship Donor',fundName:'Other',dueDate:'2027-02-01',scheduledCents:10000000,outstandingCents:10000000,countableCents:10000000},
  ];
  Object.assign(pledgeData,{revision:'pledge-one',rows,canManage:true,job:null,page:1,pages:1,matchedCount:2,source:{columns:{},queryName:'Fictional pledges'}});
  Object.assign(pledgeData.snapshot,{installmentCount:2,pledgeCount:2,checkedPledges:2,settledCount:0,duplicateRows:0,outsidePeriodRows:0});
  return {config:data.goal,savings:data.savings,reinvestmentSnapshot:data.snapshot,cashSnapshot:cashData.snapshot,cashFundNames:cashData.source.fundNames,
    pledgeData,opportunityForecast,comparison:samePeriodEstimates(samePeriodData,exportTime,'Impact'),now:exportTime};
}
