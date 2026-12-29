// Existing quota tests stand independently of prepaid billing. Explicitly
// authorize synthetic providers and opt each test studio into the free tier.
export function freeTestStudio(hub,code){
  const admin=body=>hub.enrollment.admin(body,'fixture');
  const {settings}=admin({action:'billing'});
  if(!settings.qccAuthorized||!settings.doubaoAuthorized)
    admin({...settings,action:'billingSettings',qccAuthorized:true,doubaoAuthorized:true});
  admin({action:'billingFree',code,free:true,revision:0});
}
