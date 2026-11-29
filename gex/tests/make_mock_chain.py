"""Builds a mock CBOE-format NDX chain (structure only, numbers are synthetic) for offline tests."""
import json, math, sys, datetime as dt
spot = 26726.39
now = dt.datetime(2026, 11, 29, 12)
opts = []
def g(s,k,t,iv):
    d1=(math.log(s/k)+0.5*iv*iv*t)/(iv*math.sqrt(t)); return math.exp(-0.5*d1*d1)/(math.sqrt(2*math.pi)*s*iv*math.sqrt(t))
for days in (4, 11, 18, 46):
    exp = now + dt.timedelta(days=days); t = days/365
    for k in range(24500, 29001, 50):
        for cp in "CP":
            iv = 0.20 + 0.0000004*(k-spot)**2/10
            # more call OI above spot, more put OI below; spikes at round strikes
            base = 300*math.exp(-((k-spot)/900)**2)
            oi = base*(2.0 if (cp=="C" and k>spot) or (cp=="P" and k<spot) else 0.6)
            if k % 500 == 0: oi *= 3
            if cp=="C" and k==27500: oi *= 4
            if cp=="P" and k==26000: oi *= 4
            opts.append({"option": f"NDX{exp:%y%m%d}{cp}{k*1000:08d}", "open_interest": round(oi), "iv": iv, "gamma": g(spot,k,t,iv)})
json.dump({"timestamp":"2026-11-27 16:15:00","data":{"symbol":"_NDX","current_price":spot,"options":opts}}, open(sys.argv[1],"w"))
