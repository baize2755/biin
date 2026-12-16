import React,{useEffect,useRef,useState} from 'react';

type Account = {holderName:string;bankName:string;accountNumber:string};
export type BankSummary = {holderName:string;bankName:string;lastFour:string} | {unavailable:true} | null;
type Props = {summary:BankSummary;target:{intakeId:string}|{billId:string}};

export default function ReimbursementBankAccount({summary,target}:Props){
    const [account,setAccount]=useState<Account|null>(null),[busy,setBusy]=useState(false),[note,setNote]=useState('');
    const generation=useRef(0), numberInput=useRef<HTMLInputElement>(null);
    function hide(){generation.current++;setAccount(null);setBusy(false);setNote('');}
    useEffect(()=>{
        const clearOnHide=()=>{if(document.hidden)hide();};
        document.addEventListener('visibilitychange',clearOnHide);
        return ()=>{generation.current++;document.removeEventListener('visibilitychange',clearOnHide);};
    },[]);
    useEffect(()=>{
        if(!account)return;
        const timer=window.setTimeout(hide,60000);
        return ()=>window.clearTimeout(timer);
    },[account]);
    async function reveal(){
        const request=++generation.current;
        setBusy(true);setNote('');
        try {
            const {account}=await window.filmledger.reimbursements.bankAccount(target);
            if(request!==generation.current)return;
            if(account)setAccount(account);
            else setNote('这份报销未提供收款账户。');
        }catch(error){if(request===generation.current)setNote((error as Error).message||'暂时无法查看收款账户。');}
        finally {if(request===generation.current)setBusy(false);}
    }
    async function copy(){
        if(!account)return;
        const request=generation.current;
        try{await navigator.clipboard.writeText(account.accountNumber);if(request===generation.current)setNote('已复制账号。');}
        catch{if(request===generation.current){numberInput.current?.focus();numberInput.current?.select();setNote('已选中账号，可手动复制。');}}
    }
    return <section className="reimburse-card reimburse-content reimburse-account" aria-label="收款账户">
        <b>收款账户</b>
        {!summary?<p>这份报销未提供收款账户。</p>:'unavailable' in summary?<p>收款资料暂时无法解密，请联系管理员。</p>:<>
            <dl><div><dt>户名</dt><dd>{summary.holderName}</dd></div><div><dt>开户行</dt><dd>{summary.bankName}</dd></div>
                <div><dt>账号</dt><dd>{account?<input aria-label="完整收款账号" ref={numberInput} readOnly value={account.accountNumber}/>:'•••• '+summary.lastFour}</dd></div></dl>
            <div className="reimburse-tools">
                {account?<><button className="button" type="button" onClick={copy}>复制账号</button><button className="text-button" type="button" onClick={hide}>隐藏账号</button></>:
                    <button className="text-button" type="button" onClick={reveal} disabled={busy}>{busy?'正在读取…':'查看完整账号'}</button>}
            </div>
        </>}
        {note&&<p role="status">{note}</p>}
    </section>;
}
