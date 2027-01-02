import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type { dailyReport, DailyQuery } from '@rez-claims/contracts';
import type { z } from 'zod';

export async function dailyPdf(report: ReturnType<typeof dailyReport>, filters: z.infer<typeof DailyQuery>) {
  if (!report.csv || report.conflicts) throw Error('DISPUTED_TOTALS');
  const pdf = await PDFDocument.create();
  const normal = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(.02,.14,.27);
  const usd = new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'});
  const basis = filters.basis === 'service' ? 'First service' : filters.basis === 'approved' ? 'Approval (UTC)' : 'Receipt (UTC)';
  const dates = filters.from || filters.to ? (filters.from ?? 'Start') + ' to ' + (filters.to ?? 'present') : 'All dates';
  const cols = [32,151,208,308,410,512,614,716];
  const headings = ['Date','Claims','Held','Billed','Approved','Returned','Net settled','Outstanding'];
  const rows = [...report.daily, {day:'Total', ...report.totals}];
  for (let i=0; i<rows.length; i+=19) {
    const page = pdf.addPage([752,560]);
    function text(value:string,x:number,y:number,size=10,strong=false,right=false,width=680) {
      const font = strong ? bold : normal;
      const scaled = Math.min(size,width / Math.max(.01,font.widthOfTextAtSize(value,1)));
      page.drawText(value,{x:right ? x-font.widthOfTextAtSize(value,scaled) : x,y,size:scaled,font,color:ink});
    }
    text('Daily claims',32,514,22,true);
    text('Internal report   /   Synthetic records   /   USD',716,518,10,true,true);
    text([filters.employer ?? 'All groups',basis,dates,filters.source ?? 'All runs'].join('    |    '),32,485,12,true);
    text([filters.form ?? 'All forms', filters.status ?? 'All statuses', filters.provider ? 'NPI '+filters.provider : 'All providers',
      filters.service ? 'Service '+filters.service : 'All services'].join('    |    '),32,465);
    headings.forEach((heading,j)=>text(heading,cols[j]!,432,10,true,j>0));
    rows.slice(i,i+19).forEach((r,k)=>{
      const y=411-k*19;
      const total=r.day==='Total';
      if(total || k%2===0) page.drawRectangle({x:26,y:y-5,width:698,height:18,color:total ? rgb(.82,.90,1) : rgb(.94,.96,.99)});
      [r.day,String(r.received),String(r.held),...[r.billed,r.approvedCents,r.returned,r.paid,r.outstanding].map(n=>usd.format(n/100))]
        .forEach((v,j)=>text(v,cols[j]!,y,10,total,j>0,j===1||j===2 ? 46 : 96));
    });
    text('Each matching submission counts once per run, including replays. Service filters include whole claims.',32,40,9);
    text('Page '+pdf.getPageCount(),32,22,9);
    text('Rezilient Health | Internal Use',716,22,9,true,true);
  }
  return pdf.save();
}
