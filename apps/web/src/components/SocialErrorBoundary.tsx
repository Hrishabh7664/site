import { Component, Fragment, type ReactNode } from 'react';

type State={failed:boolean;revision:number};
export default class SocialErrorBoundary extends Component<{children:ReactNode},State>{
  state:State={failed:false,revision:0};
  static getDerivedStateFromError(){return {failed:true};}
  componentDidCatch(error:Error){console.error('Page rendering failed',error);}
  render(){if(this.state.failed)return <section className="page-wrap social-error" role="alert"><h1>This section could not load</h1><p>Please try again.</p><button onClick={()=>this.setState(old=>({failed:false,revision:old.revision+1}))}>Retry</button></section>;return <Fragment key={this.state.revision}>{this.props.children}</Fragment>;}
}
