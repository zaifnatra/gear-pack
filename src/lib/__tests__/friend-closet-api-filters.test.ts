import { beforeEach, expect, it, vi } from 'vitest'
const mocks=vi.hoisted(()=>({page:vi.fn(),auth:vi.fn()}));
vi.mock('@/lib/services/friendCloset',()=>({getFriendClosetPage:mocks.page}));
vi.mock('@/lib/supabase/api',()=>({getApiUser:mocks.auth}));
import {GET} from '@/app/api/v1/users/[id]/gear/route';
beforeEach(()=>{vi.clearAllMocks();mocks.auth.mockResolvedValue({user:{id:'viewer'}});mocks.page.mockResolvedValue({success:true,data:[],total:0,categoryCounts:[],nextCursor:null})});
it('forwards authenticated filter and cursor bindings to the closet service',async()=>{
 const result=await GET(new Request('https://gearpack.test/api/v1/users/owner/gear?q=Tent&category=shelter&cursor=next'),{params:Promise.resolve({id:'owner'})});
 expect(result.status).toBe(200);expect(mocks.page).toHaveBeenCalledWith('owner','viewer','next',{query:'Tent',category:'shelter'});
 expect(await result.json()).toMatchObject({total:0,categoryCounts:[]});
});
it('does not disclose closet metadata when authentication fails',async()=>{mocks.auth.mockResolvedValue(null);expect((await GET(new Request('https://gearpack.test/api/v1/users/owner/gear?q=Tent'),{params:Promise.resolve({id:'owner'})})).status).toBe(401);expect(mocks.page).not.toHaveBeenCalled()});
