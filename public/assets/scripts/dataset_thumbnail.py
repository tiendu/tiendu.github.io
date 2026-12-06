#!/usr/bin/env python3
"""Synthetic dataset thumbnail experiment. Requires numpy pandas scipy matplotlib seaborn pillow.
Run: python dataset_thumbnail.py --out ./assets
"""
import argparse
from pathlib import Path
import numpy as np
import pandas as pd
from scipy.stats import ks_2samp
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
import seaborn as sns
from matplotlib.animation import FuncAnimation, PillowWriter

N = 100_000
BUDGETS = (100, 300, 1000, 3000)
SEEDS = (11, 22, 33, 44, 55)
METHODS = ('Head', 'Random', 'Stratified', 'Rarity', 'Coverage')
NUM = ['amount', 'latency', 'items']
CAT = ['country', 'status', 'channel']
COLORS = dict(zip(METHODS, ['#777777', '#4477aa', '#228833', '#cc6677', '#aa3377']))


def generate():
    rng = np.random.default_rng(20261206)
    group = rng.choice(3, N, p=[.72, .25, .03])
    amount = np.exp(rng.normal(np.array([4, 5.4, 6.5])[group], .45))
    latency = 25 + 12 * np.log1p(amount) + rng.normal(0, 8, N)
    items = np.maximum(1, np.rint(amount / 30 + rng.normal(0, 2, N))).astype(int)
    country = rng.choice(['US','GB','DE','VN'], N, p=[.77,.16,.069,.001])
    status = rng.choice(['ok','retry','failed'], N, p=[.985,.012,.003]).astype('U8')
    channel = rng.choice(['web','app','batch'], N, p=[.62,.37,.01])
    country[:1000] = 'US'  # deliberate ordering effect
    idx = rng.choice(np.arange(1000,N), 420, replace=False)
    amount[idx[:300]] = np.nan
    latency[idx[300:350]] = np.nan
    amount[idx[350:370]] = rng.uniform(20_000,40_000,20)
    country[idx[370:390]] = 'IS'
    status[idx[390:400]] = 'unknown'
    channel[idx[400:420]] = 'batch'
    status[idx[400:420]] = 'failed'
    latency[idx[400:420]] = rng.uniform(250,270,20)
    return pd.DataFrame(dict(id=np.arange(N),country=country,status=status,
                             channel=channel,amount=amount,latency=latency,items=items))


def encode_features(df):
    def bins(s):
        v = s.to_numpy(dtype=float)
        cuts = np.unique(np.nanquantile(v,[.001,.01,.1,.25,.5,.75,.9,.99,.999]))
        return np.where(np.isnan(v),-1,np.searchsorted(cuts,v,side='right'))
    a,l,i = (bins(df[c]) for c in NUM)
    missing = df[NUM].isna().to_numpy().dot(1 << np.arange(len(NUM)))
    families = [df[c] for c in CAT] + [a,l,i,missing,df.country+'/'+df.status,
                pd.Series(a).astype(str)+'/'+pd.Series(l).astype(str)]
    columns, offset = [], 0
    for family in families:
        codes, levels = pd.factorize(family,sort=True)
        columns.append(codes+offset)
        offset += len(levels)
    f = np.column_stack(columns).astype(np.int32)
    return f,np.bincount(f.ravel())


def coverage_order(features, freq, budget, rng):
    # Identical signatures have identical marginal scores; group them for speed.
    signatures, inverse = np.unique(features,axis=0,return_inverse=True)
    inverse = inverse.reshape(-1)
    order = rng.permutation(len(features))
    order = order[np.argsort(inverse[order],kind='stable')]
    sizes = np.bincount(inverse,minlength=len(signatures))
    starts = np.r_[0,np.cumsum(sizes)[:-1]]
    used = np.zeros(len(signatures),dtype=int)
    count = np.zeros(len(freq),dtype=int)
    scale = 1 + np.sqrt(freq)/10
    selected = []
    for _ in range(budget):
        gain = 1/(1+count/scale)
        scores = gain[signatures].sum(axis=1)
        scores[used==sizes] = -np.inf
        g = rng.choice(np.flatnonzero(scores==scores.max()))
        selected.append(order[starts[g]+used[g]])
        used[g] += 1
        count[signatures[g]] += 1
    return np.asarray(selected)


def stratified(df,budget,rng):
    groups = list(df.groupby(['country','status'],sort=True).indices.values())
    expected = np.array([len(g) for g in groups])*budget/len(df)
    counts = np.floor(expected).astype(int)
    counts[np.argsort(-(expected-counts),kind='stable')[:budget-counts.sum()]] += 1
    return np.concatenate([rng.choice(g,c,replace=False) for g,c in zip(groups,counts)])


def events(df):
    return pd.DataFrame({'Missing amount':df.amount.isna(),'Missing latency':df.latency.isna(),
        'Amount > 10k':df.amount>10000,'Country IS':df.country=='IS','Unknown status':df.status=='unknown',
        'Batch + failed + slow':(df.channel=='batch')&(df.status=='failed')&(df.latency>200)})


def metrics(full,sample):
    ks = [ks_2samp(full[c].dropna(),sample[c].dropna()).statistic if sample[c].notna().any() else 1.0 for c in NUM]
    tv = []
    for c in CAT:
        p = full[c].value_counts(normalize=True)
        q = sample[c].value_counts(normalize=True).reindex(p.index,fill_value=0)
        tv.append(.5*np.abs(p-q).sum())
    delta = np.abs(full[NUM].corr().to_numpy()-sample[NUM].corr().to_numpy())[np.triu_indices(len(NUM),1)]
    hits = events(sample).any(axis=0)
    return dict(ks=np.mean(ks),tv=np.mean(tv),correlation_error=np.mean(delta),
                missing_rate_error=np.abs(full[NUM].isna().mean()-sample[NUM].isna().mean()).mean(),
                event_coverage=hits.mean(),**{'event:'+k:int(v) for k,v in hits.items()})


def experiment(df):
    f,freq = encode_features(df)
    rarity = -np.log(freq[f]/len(df)).mean(axis=1)
    results,examples,nested = [],{},{}
    for seed in SEEDS:
        rng = np.random.default_rng(seed)
        random = rng.permutation(len(df))
        rare = np.lexsort((rng.random(len(df)),-rarity))
        cover = coverage_order(f,freq,max(BUDGETS),rng)
        for budget in BUDGETS:
            selections = dict(Head=np.arange(budget),Random=random[:budget],
                Stratified=stratified(df,budget,rng),Rarity=rare[:budget],Coverage=cover[:budget])
            for method,ids in selections.items():
                assert len(ids)==len(np.unique(ids))==budget
                sample = df.iloc[ids]
                results.append(dict(seed=seed,rows=budget,method=method,**metrics(df,sample)))
                if seed==SEEDS[0] and budget==1000:
                    examples[method]=sample
                if seed==SEEDS[0] and method=='Coverage':
                    nested[budget]=sample
        print(f'Completed seed {seed}',flush=True)
    return pd.DataFrame(results),examples,nested


def figures(df,r,examples,nested,out,animate):
    sns.set_theme(style='whitegrid',context='notebook')
    plt.rcParams.update({'svg.hashsalt':'dataset-thumbnail','svg.fonttype':'none','font.size':10})
    def save(fig,name):
        path = out/f'dataset_thumbnail_{name}.svg'
        fig.savefig(path,bbox_inches='tight',metadata={'Date':None})
        # Matplotlib writes trailing whitespace in path data; normalize for Git.
        path.write_text('\n'.join(line.rstrip() for line in path.read_text().splitlines())+'\n')
        plt.close(fig)
    def scatter(ax,sample,title,alpha=.45,size=7):
        good = sample.amount.notna() & sample.latency.notna()
        ax.scatter(sample.loc[good,'amount'],sample.loc[good,'latency'],s=size,color='#4477aa',
                   alpha=alpha,linewidths=0,rasterized=len(sample)>3000)
        ax.set(xscale='log',xlim=(5,50000),ylim=(0,285),title=title,xlabel='Amount (log scale)',ylabel='Latency (ms)')
    all_samples = [('Original',df),*examples.items()]
    fig,axes = plt.subplots(2,3,figsize=(12,7),constrained_layout=True)
    for ax,(name,s) in zip(axes.flat,all_samples):
        scatter(ax,s,f'{name} · {len(s):,} rows',.08 if name=='Original' else .45,3 if name=='Original' else 7)
    fig.suptitle('Same row budget, different views of the data (seed 11)')
    save(fig,'sampling')
    fig,axes = plt.subplots(1,2,figsize=(10,4),constrained_layout=True)
    for ax,c in zip(axes,['amount','latency']):
        for name,s in all_samples:
            v = np.sort(s[c].dropna().to_numpy())
            ax.step(v,np.arange(1,len(v)+1)/len(v),where='post',label=name,color=COLORS.get(name,'#222222'),
                    linewidth=2 if name=='Original' else 1.2,rasterized=name=='Original')
        ax.set(xlabel=c.capitalize(),ylabel='Empirical cumulative probability',title=c.capitalize())
        if c=='amount': ax.set_xscale('log')
    axes[1].legend(loc='lower right',fontsize=8)
    fig.suptitle('Numerical distributions, excluding missing values (seed 11)')
    save(fig,'distributions')
    fig,axes = plt.subplots(2,3,figsize=(10,6.5),constrained_layout=True)
    for ax,(name,s) in zip(axes.flat,all_samples):
        sns.heatmap(s[NUM].corr(),vmin=-1,vmax=1,cmap='vlag',annot=True,fmt='.2f',square=True,cbar=False,ax=ax)
        ax.set_title(name); ax.tick_params(axis='x',rotation=25); ax.tick_params(axis='y',rotation=0)
    fig.suptitle('Pearson correlations (pairwise complete observations, seed 11)')
    save(fig,'correlations')
    data = r[r.rows==1000].groupby('method')[[c for c in r if c.startswith('event:')]].mean().reindex(METHODS)
    data.columns = [c.split(':',1)[1] for c in data]
    fig,ax = plt.subplots(figsize=(10,4),constrained_layout=True)
    sns.heatmap(data,vmin=0,vmax=1,cmap='Blues',annot=True,fmt='.0%',ax=ax,cbar_kws={'label':'Fraction of runs with ≥1 row'})
    ax.tick_params(axis='x',rotation=25); ax.tick_params(axis='y',rotation=0)
    ax.set(xlabel='',ylabel='',title='Rare-event presence across five seeds · 1,000 rows')
    save(fig,'rare_events')
    fig,axes = plt.subplots(2,2,figsize=(10,7),constrained_layout=True)
    for ax,(key,title) in zip(axes.flat,[('ks','Mean numerical KS distance ↓'),('tv','Mean categorical TV distance ↓'),
            ('correlation_error','Mean absolute correlation error ↓'),('event_coverage','Event-type coverage ↑')]):
        for name in METHODS:
            g=r[r.method==name].groupby('rows')[key]
            means,lo,hi=g.mean(),g.min(),g.max(); x=means.index.to_numpy()/len(df)*100
            ax.plot(x,means.to_numpy(),marker='o',color=COLORS[name],label=name)
            ax.fill_between(x,lo.to_numpy(),hi.to_numpy(),alpha=.09,color=COLORS[name])
        ax.set(xscale='log',xlabel='Original rows retained (%)',title=title,ylim=(0,1.03) if key=='event_coverage' else (0,None))
        ax.set_xticks([.1,.3,1,3],labels=['0.1','0.3','1','3'])
    axes.flat[0].legend(fontsize=8)
    fig.suptitle('Reduction trade-offs · mean and min–max across five seeds')
    save(fig,'distortion')
    if animate:
        fig,ax=plt.subplots(figsize=(7,4.5),constrained_layout=True)
        frames=[(len(df),df),*sorted(nested.items(),reverse=True)]
        def draw(i):
            ax.clear(); n,s=frames[i]
            scatter(ax,s,f'{n:,} rows retained ({n/len(df):.1%})',.15 if n==len(df) else .6,4 if n==len(df) else 12)
        anim=FuncAnimation(fig,draw,frames=[0,0,1,2,3,4,4],interval=850,repeat=True)
        anim.save(out/'dataset_thumbnail_progression.gif',writer=PillowWriter(fps=1.2),dpi=95)
        plt.close(fig)


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--out',type=Path,default=Path(__file__).resolve().parents[1])
    p.add_argument('--no-gif',action='store_true'); args=p.parse_args()
    images,data=args.out/'images',args.out/'data'
    images.mkdir(parents=True,exist_ok=True); data.mkdir(parents=True,exist_ok=True)
    df=generate(); r,examples,nested=experiment(df)
    r.to_csv(data/'dataset_thumbnail_metrics.csv',index=False,float_format='%.8f')
    events(df).sum().rename('count').to_csv(data/'dataset_thumbnail_event_counts.csv',index_label='event')
    print(events(df).sum().to_string())
    print(r[r.rows==1000].groupby('method')[['ks','tv','correlation_error','missing_rate_error','event_coverage']].mean().round(4).to_string())
    figures(df,r,examples,nested,images,not args.no_gif)

if __name__=='__main__':
    main()
