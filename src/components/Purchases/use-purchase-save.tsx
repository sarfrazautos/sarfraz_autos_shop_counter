import { useState } from "react";
import { submitOnce } from "@/lib/api/submit-once";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

export function usePurchaseSave() {
	const [review, setReview] = useState<{changes:string[]; resolve:(ok:boolean)=>void} | null>(null);
	function finish(ok:boolean) {
		review?.resolve(ok);
		setReview(null);
	}
	async function savePurchase(url:string, init:RequestInit) {
		const response = await submitOnce(url, init);
		if (response.status !== 409) return response;
		const {changes} = await response.clone().json();
		if (!Array.isArray(changes)) return response;
		const confirmed = await new Promise<boolean>(resolve => setReview({changes,resolve}));
		if (!confirmed) return null;
		return submitOnce(url, {...init, body:JSON.stringify({...JSON.parse(String(init.body)),confirmCosts:changes})});
	}
	const costDialog = <Dialog open={!!review} onOpenChange={open => { if (!open) finish(false); }}>
		<DialogContent>
			<DialogTitle>Purchase cost changed</DialogTitle>
			<DialogDescription>Existing pieces keep their original costs. Oldest stock sells first.</DialogDescription>
			<ul className="max-h-[50vh] divide-y overflow-auto text-sm">
				{review?.changes.map((change,index) => <li className="py-2" key={index}>{change}</li>)}
			</ul>
			<div className="flex justify-end gap-2">
				<Button variant="outline" onClick={() => finish(false)}>Go back</Button>
				<Button onClick={() => finish(true)}>Save purchase</Button>
			</div>
		</DialogContent>
	</Dialog>;
	return {savePurchase,costDialog};
}
