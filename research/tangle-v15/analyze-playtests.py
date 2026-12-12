#!/usr/bin/env python3
"""Local, opt-in analysis. No network. Python 3 standard library only.
Fit relative-time proxy weights only when there is enough user-supplied data.
Session IDs are anonymous session identifiers, not verified distinct people.
"""
import argparse, json, math, statistics as st
from pathlib import Path
from collections import defaultdict, Counter
from itertools import combinations
BASE=Path(__file__).resolve().parent
mean=lambda xs:st.mean(xs) if xs else None
median=lambda xs:st.median(xs) if xs else None
FEATURES=['local','outer','inner','group','trace','global','adaptive']

def solve(a,b):
    a=[list(row)+[v] for row,v in zip(a,b)];n=len(b)
    for i in range(n):
        k=max(range(i,n),key=lambda k:abs(a[k][i]));a[k],a[i]=a[i],a[k]
        p=a[i][i]
        if abs(p)<1e-12:raise ValueError('singular matrix')
        a[i]=[x/p for x in a[i]]
        for j in range(n):
            if j!=i:
                q=a[j][i];a[j]=[x-q*y for x,y in zip(a[j],a[i])]
    return [x[-1] for x in a]

def fit(rows):
    n=len(FEATURES);sc=[max(.01,math.sqrt(st.mean(r['x'][i]**2 for r in rows))) for i in range(n)];A=[[0.0]*n for _ in range(n)];b=[0.0]*n
    for row in rows:
        x=[v/s for v,s in zip(row['x'],sc)];w=row['w']
        for i in range(n):
            b[i]+=w*x[i]*row['y']
            for j in range(n):A[i][j]+=w*x[i]*x[j]
    for i in range(n):A[i][i]+=1.0 # fixed ridge, not tuned on held-out data
    return [v/s for v,s in zip(solve(A,b),sc)]

def cv(rows,key):
    tests=[];labels=sorted(set(r['session'] for r in rows) if key=='session' else set(b for r in rows for b in r['boards']))
    for label in labels:
        contains=lambda r:r['session']==label if key=='session' else label in r['boards']
        train=[r for r in rows if not contains(r)];test=[r for r in rows if contains(r)]
        if len(train)<15 or not test:continue
        coef=fit(train);tests.append({'group':label,'pairs':len(test),'mae':mean([abs(sum(c*x for c,x in zip(coef,r['x']))-r['y']) for r in test]),'zeroBaselineMae':mean([abs(r['y']) for r in test])})
    return {'folds':len(tests),'meanMAE':mean([t['mae'] for t in tests]),'zeroBaselineMAE':mean([t['zeroBaselineMae'] for t in tests]),'detail':tests}

def main():
    p=argparse.ArgumentParser();p.add_argument('exports',nargs='+',type=Path);p.add_argument('--qa',action='store_true',help='Mark browser-generated input as QA; never fit calibration');p.add_argument('--out',type=Path,default=Path('human-summary.json'));args=p.parse_args()
    boards={b['blindId']:b for b in json.loads((BASE/'board-features.json').read_text())};sessions={};errors=[]
    for file in args.exports:
        s=json.loads(file.read_text())
        if s.get('schema')!='tangle-blind-v15.1' or not isinstance(s.get('attempts'),list):raise ValueError(f'Unexpected schema: {file}')
        sid=s['sessionId'];store=sessions.setdefault(sid,{})
        for a in s['attempts']:
            aid=a['attemptId'];old=store.get(aid)
            if old is None or len(a.get('events',[]))>=len(old.get('events',[])):store[aid]=a
    records=[];steps=[]
    for sid,attempts in sessions.items():
        first=set()
        for a in attempts.values():
            bid=a.get('boardId');ev=a.get('events',[])
            if bid not in boards or not ev or ev[0].get('type')!='start':errors.append({'attemptId':a.get('attemptId'),'reason':'unknown board or missing start'});continue
            times=[e.get('activeMs',-1) for e in ev]
            if any(not isinstance(t,(int,float)) or not math.isfinite(t) or t<0 for t in times) or times!=sorted(times):errors.append({'attemptId':a['attemptId'],'reason':'nonmonotone clock'});continue
            shots=[e for e in ev if e.get('type')=='shot'];ok=[e for e in shots if e.get('legal') is True];wrong=[e for e in shots if e.get('legal') is False];cleared=a.get('outcome')=='cleared'
            if len(ok)>42 or len(set(e.get('arrow') for e in ok))!=len(ok) or (cleared and len(ok)!=42) or a.get('errors')!=len(wrong) or [e.get('priorStep') for e in ok]!=list(range(len(ok))):errors.append({'attemptId':a['attemptId'],'reason':'shot count or order mismatch'});continue
            primary=bid not in first;first.add(bid);r={'session':sid,'board':bid,'arm':boards[bid]['arm'],'position':a['position'],'primary':primary,'outcome':a['outcome'],'cleared':cleared,'arrowsCleared':len(ok),'activeMs':times[-1],'errors':len(wrong),'penaltyMs':a.get('penaltyMs',0),'rating':a.get('rating'),'inspections':sum(e.get('type')=='inspect' for e in ev),'zoomEvents':sum(e.get('type')=='zoom' for e in ev)};records.append(r)
            if primary:
                for e in ok:steps.append({'session':sid,'board':bid,'arm':r['arm'],'phase':'early' if e['priorStep']<14 else 'middle' if e['priorStep']<28 else 'late','step':e['priorStep'],'thinkMs':e['thinkMs'],'censored':False})
                if not cleared and len(ok)<42:steps.append({'session':sid,'board':bid,'arm':r['arm'],'phase':'early' if len(ok)<14 else 'middle' if len(ok)<28 else 'late','step':len(ok),'thinkMs':times[-1]-(ok[-1]['activeMs'] if ok else 0),'censored':True})
    primary=[r for r in records if r['primary']];arms={}
    for arm in sorted(set(r['arm'] for r in primary)):
        q=[r for r in primary if r['arm']==arm];done=[r for r in q if r['cleared']];arms[arm]={'attempts':len(q),'cleared':len(done),'completionRate':len(done)/len(q),'medianActiveMsCleared':median([r['activeMs'] for r in done]),'medianErrorsCleared':median([r['errors'] for r in done]),'medianRating':median([r['rating'] for r in q if r['rating'] in [1,2,3,4,5]]),'outcomes':dict(Counter(r['outcome'] for r in q)),'phaseMedianCompletedStepMs':{ph:median([s['thinkMs'] for s in steps if s['arm']==arm and s['phase']==ph and not s['censored']]) for ph in ['early','middle','late']}}
    per=defaultdict(list)
    for r in primary:
        if r['cleared'] and r['activeMs']>0:per[r['session']].append(r)
    good={sid:q for sid,q in per.items() if len(q)>=4};fitboards=set(r['board'] for q in good.values() for r in q);pairs=[]
    for sid,q in good.items():
        n=len(q)*(len(q)-1)/2
        for a,b in combinations(q,2):
            fa=boards[a['board']]['byPolicy'];fb=boards[b['board']]['byPolicy'];pairs.append({'session':sid,'boards':[a['board'],b['board']],'x':[x-y for x,y in zip(fa,fb)],'y':math.log(a['activeMs']/b['activeMs']),'w':1/n})
    if not args.qa and len(good)>=5 and len(fitboards)>=8 and len(pairs)>=30:
        coef=fit(pairs);cal={'status':'exploratory-fit','coefficients':dict(zip(FEATURES,coef)),'pairs':len(pairs),'leaveSessionOut':cv(pairs,'session'),'leaveBoardOut':cv(pairs,'board'),'note':'Relative log time among completed first attempts only, equal session weight in training. Selection/censoring and repeated related boards can bias results. Session IDs do not prove distinct people. Not automatic promotion.'}
    else:cal={'status':'not-fit','reason':'QA input' if args.qa else 'Require >=5 sessions each with >=4 completed first attempts, >=8 boards, >=30 pairs','eligibleSessions':len(good),'eligibleBoards':len(fitboards),'pairs':len(pairs)}
    result={'qa':args.qa,'sessions':len(sessions),'attempts':len(records),'primaryAttempts':len(primary),'invalidAttempts':errors,'arms':arms,'calibration':cal,'records':records,'steps':steps};args.out.write_text(json.dumps(result,indent=2));print(json.dumps({k:v for k,v in result.items() if k not in ['records','steps']},indent=2))
if __name__=='__main__':main()
