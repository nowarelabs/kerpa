import { RpcStub } from "capnweb";
import { Api, Envelope } from "../../../shared/types";

let nid = 0;
const newActionId = (): string =>
  `act_${Date.now().toString(36)}${(nid++).toString(36)}`;

export abstract class BaseAction<TParams = void, TResult = void> {
  readonly actionId: string;
  readonly timestamp: number;

  constructor(
    public readonly storeId: string,
    public readonly params: TParams,
  ) {
    this.actionId = newActionId();
    this.timestamp = Date.now();
  }

  /** Concrete actions implement this to define the RPC call */
  abstract dispatch(rpc: RpcStub<Api>): Promise<Envelope<TResult>>;
}
