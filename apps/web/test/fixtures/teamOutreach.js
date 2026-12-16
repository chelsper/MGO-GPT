import { report } from "./projectOutreach";

export function teamFixture() {
  const project = {key:report.key,title:report.title,revision:"v1",settingsVersion:1,
    snapshotAt:"2026-12-15T10:00:00Z", deadline:"2026-12-31",callers:[{id:8,name:"Fictional Caller"}]};
  const assignment = {caller:8, callerName:"Fictional Caller",source:project.key,due:"2026-12-31",
    version:1,stage:"not_started"};
  return {
    lists:[{key:"prospect-pool",title:"Prospect Pool"}, project],
    today:"2026-12-16",checkedAt:"2026-12-16T13:30:00Z",
    rows:[
      {id:"new",name:"Fictional Addison",source:report.key,caller:null,callerName:"Unassigned",constituentId:"123",version:0,assignable:true},
      {...assignment,id:"pool:1",poolId:"1",name:"Fictional Blair",source:"prospect-pool",stage:"follow_up",
        state:"confirmed",outcome:"voicemail",date:"2026-12-10",due:"2026-12-12"},
      {...assignment,id:"c",name:"Fictional Cameron",stage:"complete",draft:true,state:"draft",outcome:"no_answer",date:"2026-12-15"},
      {...assignment,id:"d",name:"Fictional Dakota",stage:"complete",reason:"Duplicate outreach"},
      {...assignment,id:"e",name:"Fictional Emery",stage:"complete",state:"confirmed",outcome:"reached",date:"2026-12-15"},
    ],
  };
}

export function mockTeamRequests() {
  const data = teamFixture();
  const requests = [];
  return { requests, data, async fetch(url,options={}) {
    if (url !== "/api/project-outreach/manager") throw new Error("Unexpected network request");
    const body = options.body && JSON.parse(options.body);
    requests.push({url,method:options.method || "GET",body});
    if (!body) return Response.json(data);
    if (body.project !== report.key || !body.confirm || body.assigneeId !== 8 ||
        body.people.length !== 1 || body.people[0].constituentId !== "123" || body.people[0].version !== 0)
      return Response.json({error:"Fictional conflict"},{status:409});
    Object.assign(data.rows[0],{caller:8,callerName:"Fictional Caller",version:1,due:body.dueDate,stage:"not_started"});
    return Response.json({changed:1});
  } };
}
